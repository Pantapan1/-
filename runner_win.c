#define _WIN32_WINNT 0x0601
#define WIN32_LEAN_AND_MEAN
#include <winsock2.h>
#include <ws2tcpip.h>
#include <windows.h>
#include <shellapi.h>
#include <ctype.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

#define MAGIC_STR "RNPKDATA"
#define FOOTER_SIZE 28
#define MAX_PATH_LEN 1024
#define MAX_SAVE_SIZE (4 * 1024 * 1024)
#define MAX_FILES 8192

static char g_game_dir[MAX_PATH_LEN];
static char g_save_path[MAX_PATH_LEN + 64];
static volatile LONG g_running = 1;
static volatile time_t g_last_activity = 0;
static CRITICAL_SECTION g_save_cs;
static SOCKET g_listen_sock = INVALID_SOCKET;

static uint32_t read_u32_le(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static uint64_t read_u64_le(const uint8_t *p) {
    return (uint64_t)p[0] | ((uint64_t)p[1] << 8) | ((uint64_t)p[2] << 16) | ((uint64_t)p[3] << 24)
         | ((uint64_t)p[4] << 32) | ((uint64_t)p[5] << 40) | ((uint64_t)p[6] << 48) | ((uint64_t)p[7] << 56);
}

static void show_err(const char *msg) {
    MessageBoxA(NULL, msg, "RenPocket Game", MB_OK | MB_ICONERROR);
}

static int ensure_dir_recursive_a(const char *path) {
    char tmp[MAX_PATH_LEN];
    size_t len = strlen(path);
    if (len == 0 || len >= MAX_PATH_LEN) return -1;
    memcpy(tmp, path, len + 1);
    for (char *p = tmp; *p; p++) {
        if (*p == '/') *p = '\\';
    }
    for (char *p = tmp; *p; p++) {
        if (*p == '\\' && p > tmp && *(p - 1) != ':') {
            *p = '\0';
            CreateDirectoryA(tmp, NULL);
            *p = '\\';
        }
    }
    CreateDirectoryA(tmp, NULL);
    return 0;
}

static int ensure_parent_dir_a(const char *filepath) {
    char tmp[MAX_PATH_LEN];
    size_t len = strlen(filepath);
    if (len == 0 || len >= MAX_PATH_LEN) return -1;
    memcpy(tmp, filepath, len + 1);
    char *s1 = strrchr(tmp, '\\');
    char *s2 = strrchr(tmp, '/');
    char *slash = s1 > s2 ? s1 : s2;
    if (!slash) return 0;
    *slash = '\0';
    return ensure_dir_recursive_a(tmp);
}

static int is_safe_rel_path(const char *rel) {
    if (!rel || !rel[0]) return 0;
    if (rel[0] == '/' || rel[0] == '\\') return 0;
    if (strchr(rel, '\\') != NULL) return 0;
    if (strchr(rel, ':') != NULL) return 0;
    const char *p = rel;
    while (*p) {
        if (p[0] == '.' && p[1] == '.' && (p[2] == '/' || p[2] == '\0')) {
            if (p == rel || *(p - 1) == '/') return 0;
        }
        p++;
    }
    return 1;
}

static uint64_t fnv1a_sig(const wchar_t *path, uint64_t size) {
    uint64_t h = 1469598103934665603ULL;
    h ^= size;
    h *= 1099511628211ULL;
    for (const wchar_t *p = path; *p; p++) {
        h ^= (uint16_t)(*p);
        h *= 1099511628211ULL;
    }
    return h;
}

static int extract_payload(const wchar_t *self_path, uint64_t *out_sig) {
    FILE *fp = _wfopen(self_path, L"rb");
    if (!fp) {
        show_err("Не удалось открыть файл игры.");
        return -1;
    }
    _fseeki64(fp, 0, SEEK_END);
    int64_t end_pos = _ftelli64(fp);
    if (end_pos < FOOTER_SIZE) {
        fclose(fp);
        show_err("Внутри EXE нет упакованного проекта RenPocket.");
        return -1;
    }
    _fseeki64(fp, end_pos - FOOTER_SIZE, SEEK_SET);
    uint8_t footer[FOOTER_SIZE];
    if (fread(footer, 1, FOOTER_SIZE, fp) != FOOTER_SIZE || memcmp(footer + 20, MAGIC_STR, 8) != 0) {
        fclose(fp);
        show_err("Не найден блок игровых данных (RNPKDATA).");
        return -1;
    }

    uint32_t file_count = read_u32_le(footer);
    uint64_t payload_offset = read_u64_le(footer + 4);
    uint64_t payload_size = read_u64_le(footer + 12);
    if (file_count == 0 || file_count > MAX_FILES ||
        payload_offset + payload_size + FOOTER_SIZE != (uint64_t)end_pos) {
        fclose(fp);
        show_err("Архив внутри EXE повреждён.");
        return -1;
    }

    uint64_t sig = fnv1a_sig(self_path, (uint64_t)end_pos);
    *out_sig = sig;

    char temp_base[MAX_PATH_LEN];
    DWORD tlen = GetTempPathA((DWORD)sizeof(temp_base), temp_base);
    if (tlen == 0 || tlen >= sizeof(temp_base)) {
        strcpy(temp_base, ".\\");
    }
    snprintf(g_game_dir, sizeof(g_game_dir), "%sRenPocket_%016llx", temp_base, (unsigned long long)sig);
    ensure_dir_recursive_a(g_game_dir);

    _fseeki64(fp, (int64_t)payload_offset, SEEK_SET);
    uint8_t buf[65536];
    for (uint32_t i = 0; i < file_count; i++) {
        uint8_t len4[4];
        if (fread(len4, 1, 4, fp) != 4) {
            fclose(fp);
            return -1;
        }
        uint32_t path_len = read_u32_le(len4);
        if (path_len == 0 || path_len > 512) {
            fclose(fp);
            return -1;
        }
        char rel[516];
        if (fread(rel, 1, path_len, fp) != path_len) {
            fclose(fp);
            return -1;
        }
        rel[path_len] = '\0';
        uint8_t len8[8];
        if (fread(len8, 1, 8, fp) != 8) {
            fclose(fp);
            return -1;
        }
        uint64_t data_len = read_u64_le(len8);
        if (!is_safe_rel_path(rel)) {
            fclose(fp);
            return -1;
        }
        char out_path[MAX_PATH_LEN];
        int n = snprintf(out_path, sizeof(out_path), "%s\\%s", g_game_dir, rel);
        if (n < 0 || n >= (int)sizeof(out_path)) {
            fclose(fp);
            return -1;
        }
        for (char *p = out_path; *p; p++) {
            if (*p == '/') *p = '\\';
        }
        ensure_parent_dir_a(out_path);
        FILE *out = fopen(out_path, "wb");
        if (!out) {
            fclose(fp);
            return -1;
        }
        uint64_t remaining = data_len;
        while (remaining > 0) {
            size_t chunk = remaining > sizeof(buf) ? sizeof(buf) : (size_t)remaining;
            if (fread(buf, 1, chunk, fp) != chunk || fwrite(buf, 1, chunk, out) != chunk) {
                fclose(out);
                fclose(fp);
                return -1;
            }
            remaining -= chunk;
        }
        fclose(out);
    }
    fclose(fp);
    return 0;
}

static void init_save_path(uint64_t fallback_sig) {
    char game_id[80];
    snprintf(game_id, sizeof(game_id), "game_%016llx", (unsigned long long)fallback_sig);
    char ppath[MAX_PATH_LEN + 32];
    snprintf(ppath, sizeof(ppath), "%s\\project.json", g_game_dir);
    FILE *fp = fopen(ppath, "rb");
    if (fp) {
        char head[2048];
        size_t nr = fread(head, 1, sizeof(head) - 1, fp);
        head[nr] = '\0';
        fclose(fp);
        char *id_key = strstr(head, "\"id\"");
        if (id_key) {
            char *colon = strchr(id_key, ':');
            char *q1 = colon ? strchr(colon, '"') : NULL;
            if (q1) {
                q1++;
                char tmp[64];
                size_t k = 0;
                while (*q1 && *q1 != '"' && k < sizeof(tmp) - 1) {
                    unsigned char ch = (unsigned char)*q1;
                    if (isalnum(ch) || ch == '_' || ch == '-') tmp[k++] = (char)ch;
                    q1++;
                }
                tmp[k] = '\0';
                if (k > 0) snprintf(game_id, sizeof(game_id), "%s", tmp);
            }
        }
    }
    const char *appdata = getenv("APPDATA");
    if (!appdata || !appdata[0]) appdata = ".";
    char save_dir[MAX_PATH_LEN + 16];
    snprintf(save_dir, sizeof(save_dir), "%s\\RenPocket\\%s", appdata, game_id);
    ensure_dir_recursive_a(save_dir);
    snprintf(g_save_path, sizeof(g_save_path), "%s\\saves.json", save_dir);
}

static int ends_with_ci(const char *s, const char *suffix) {
    size_t sl = strlen(s), xl = strlen(suffix);
    if (sl < xl) return 0;
    return _stricmp(s + sl - xl, suffix) == 0;
}

static const char *mime_for_path(const char *path) {
    if (ends_with_ci(path, ".html") || ends_with_ci(path, ".htm")) return "text/html; charset=utf-8";
    if (ends_with_ci(path, ".js")) return "application/javascript; charset=utf-8";
    if (ends_with_ci(path, ".css")) return "text/css; charset=utf-8";
    if (ends_with_ci(path, ".json")) return "application/json; charset=utf-8";
    if (ends_with_ci(path, ".rpy") || ends_with_ci(path, ".txt")) return "text/plain; charset=utf-8";
    if (ends_with_ci(path, ".png")) return "image/png";
    if (ends_with_ci(path, ".jpg") || ends_with_ci(path, ".jpeg")) return "image/jpeg";
    if (ends_with_ci(path, ".webp")) return "image/webp";
    if (ends_with_ci(path, ".gif")) return "image/gif";
    if (ends_with_ci(path, ".svg")) return "image/svg+xml";
    if (ends_with_ci(path, ".mp3")) return "audio/mpeg";
    if (ends_with_ci(path, ".ogg")) return "audio/ogg";
    if (ends_with_ci(path, ".wav")) return "audio/wav";
    if (ends_with_ci(path, ".m4a")) return "audio/mp4";
    return "application/octet-stream";
}

static const char *str_find_ci(const char *haystack, const char *needle) {
    size_t nlen = strlen(needle);
    if (nlen == 0) return haystack;
    for (const char *p = haystack; *p; p++) {
        if (_strnicmp(p, needle, nlen) == 0) return p;
    }
    return NULL;
}

static void url_decode(const char *src, char *dst, size_t dst_size) {
    size_t i = 0;
    while (*src && i + 1 < dst_size) {
        if (*src == '%' && isxdigit((unsigned char)src[1]) && isxdigit((unsigned char)src[2])) {
            char hex[3] = { src[1], src[2], '\0' };
            dst[i++] = (char)strtol(hex, NULL, 16);
            src += 3;
        } else if (*src == '+') {
            dst[i++] = ' ';
            src++;
        } else {
            dst[i++] = *src++;
        }
    }
    dst[i] = '\0';
}

static int send_all(SOCKET s, const void *data, size_t len) {
    const char *p = (const char *)data;
    while (len > 0) {
        int chunk = len > 65536 ? 65536 : (int)len;
        int n = send(s, p, chunk, 0);
        if (n <= 0) return -1;
        p += n;
        len -= (size_t)n;
    }
    return 0;
}

static void send_simple(SOCKET s, const char *status, const char *ctype, const char *body, size_t body_len) {
    char header[512];
    int hlen = snprintf(
        header, sizeof(header),
        "HTTP/1.1 %s\r\n"
        "Content-Type: %s\r\n"
        "Content-Length: %zu\r\n"
        "Cache-Control: no-store\r\n"
        "Connection: close\r\n\r\n",
        status, ctype, body_len
    );
    send_all(s, header, (size_t)hlen);
    if (body_len > 0) send_all(s, body, body_len);
}

static DWORD WINAPI handle_client(LPVOID arg) {
    SOCKET s = (SOCKET)(uintptr_t)arg;
    g_last_activity = time(NULL);

    char header_buf[16384];
    size_t total = 0;
    char *header_end = NULL;
    while (total < sizeof(header_buf) - 1) {
        int n = recv(s, header_buf + total, (int)(sizeof(header_buf) - 1 - total), 0);
        if (n <= 0) {
            closesocket(s);
            return 0;
        }
        total += (size_t)n;
        header_buf[total] = '\0';
        header_end = strstr(header_buf, "\r\n\r\n");
        if (header_end) break;
    }
    if (!header_end) {
        send_simple(s, "400 Bad Request", "text/plain", "Bad Request", 11);
        closesocket(s);
        return 0;
    }

    char method[16] = {0}, raw_url[1024] = {0};
    if (sscanf(header_buf, "%15s %1023s", method, raw_url) != 2) {
        closesocket(s);
        return 0;
    }
    char *qmark = strchr(raw_url, '?');
    if (qmark) *qmark = '\0';
    char decoded[1024];
    url_decode(raw_url, decoded, sizeof(decoded));

    if (strcmp(decoded, "/__quit") == 0 && strcmp(method, "POST") == 0) {
        const char *ok = "{\"ok\":true}";
        send_simple(s, "200 OK", "application/json", ok, strlen(ok));
        closesocket(s);
        InterlockedExchange(&g_running, 0);
        if (g_listen_sock != INVALID_SOCKET) closesocket(g_listen_sock);
        return 0;
    }
    if (strcmp(decoded, "/__ping") == 0) {
        const char *ok = "{\"ok\":true}";
        send_simple(s, "200 OK", "application/json", ok, strlen(ok));
        closesocket(s);
        return 0;
    }
    if (strcmp(decoded, "/__save") == 0 && strcmp(method, "GET") == 0) {
        EnterCriticalSection(&g_save_cs);
        FILE *fp = fopen(g_save_path, "rb");
        if (!fp) {
            LeaveCriticalSection(&g_save_cs);
            send_simple(s, "200 OK", "application/json", "{}", 2);
            closesocket(s);
            return 0;
        }
        fseek(fp, 0, SEEK_END);
        long sz = ftell(fp);
        fseek(fp, 0, SEEK_SET);
        if (sz <= 0 || sz > MAX_SAVE_SIZE) {
            fclose(fp);
            LeaveCriticalSection(&g_save_cs);
            send_simple(s, "200 OK", "application/json", "{}", 2);
            closesocket(s);
            return 0;
        }
        char *data = (char *)malloc((size_t)sz);
        if (!data || fread(data, 1, (size_t)sz, fp) != (size_t)sz) {
            free(data);
            fclose(fp);
            LeaveCriticalSection(&g_save_cs);
            send_simple(s, "200 OK", "application/json", "{}", 2);
            closesocket(s);
            return 0;
        }
        fclose(fp);
        LeaveCriticalSection(&g_save_cs);
        send_simple(s, "200 OK", "application/json", data, (size_t)sz);
        free(data);
        closesocket(s);
        return 0;
    }
    if (strcmp(decoded, "/__save") == 0 && strcmp(method, "POST") == 0) {
        size_t content_len = 0;
        const char *cl = str_find_ci(header_buf, "\r\nContent-Length:");
        if (cl) content_len = (size_t)_strtoui64(cl + 17, NULL, 10);
        if (content_len > MAX_SAVE_SIZE) {
            send_simple(s, "413 Payload Too Large", "text/plain", "Too large", 9);
            closesocket(s);
            return 0;
        }
        char *body_start = header_end + 4;
        size_t already = total - (size_t)(body_start - header_buf);
        char *body = (char *)malloc(content_len + 1);
        if (!body) {
            closesocket(s);
            return 0;
        }
        size_t copied = already > content_len ? content_len : already;
        if (copied > 0) memcpy(body, body_start, copied);
        while (copied < content_len) {
            int n = recv(s, body + copied, (int)(content_len - copied), 0);
            if (n <= 0) break;
            copied += (size_t)n;
        }
        body[copied] = '\0';

        EnterCriticalSection(&g_save_cs);
        char tmp_path[MAX_PATH_LEN + 80];
        snprintf(tmp_path, sizeof(tmp_path), "%s.tmp", g_save_path);
        FILE *fp = fopen(tmp_path, "wb");
        if (fp) {
            fwrite(body, 1, copied, fp);
            fclose(fp);
            MoveFileExA(tmp_path, g_save_path, MOVEFILE_REPLACE_EXISTING);
        }
        LeaveCriticalSection(&g_save_cs);
        free(body);
        const char *ok = "{\"ok\":true}";
        send_simple(s, "200 OK", "application/json", ok, strlen(ok));
        closesocket(s);
        return 0;
    }

    const char *rel = decoded[0] == '/' ? decoded + 1 : decoded;
    if (!rel[0]) rel = "index.html";
    if (!is_safe_rel_path(rel)) {
        send_simple(s, "403 Forbidden", "text/plain", "Forbidden", 9);
        closesocket(s);
        return 0;
    }
    char file_path[MAX_PATH_LEN];
    int n = snprintf(file_path, sizeof(file_path), "%s\\%s", g_game_dir, rel);
    if (n < 0 || n >= (int)sizeof(file_path)) {
        send_simple(s, "404 Not Found", "text/plain", "Not Found", 9);
        closesocket(s);
        return 0;
    }
    for (char *p = file_path; *p; p++) {
        if (*p == '/') *p = '\\';
    }
    FILE *fp = fopen(file_path, "rb");
    if (!fp) {
        send_simple(s, "404 Not Found", "text/plain", "Not Found", 9);
        closesocket(s);
        return 0;
    }
    _fseeki64(fp, 0, SEEK_END);
    int64_t fsz = _ftelli64(fp);
    _fseeki64(fp, 0, SEEK_SET);
    if (fsz < 0) {
        fclose(fp);
        send_simple(s, "404 Not Found", "text/plain", "Not Found", 9);
        closesocket(s);
        return 0;
    }
    char hdr[512];
    int hlen = snprintf(
        hdr, sizeof(hdr),
        "HTTP/1.1 200 OK\r\n"
        "Content-Type: %s\r\n"
        "Content-Length: %lld\r\n"
        "Cache-Control: no-cache\r\n"
        "Connection: close\r\n\r\n",
        mime_for_path(file_path), (long long)fsz
    );
    send_all(s, hdr, (size_t)hlen);
    uint8_t buf[65536];
    size_t nr;
    while ((nr = fread(buf, 1, sizeof(buf), fp)) > 0) {
        if (send_all(s, buf, nr) != 0) break;
    }
    fclose(fp);
    closesocket(s);
    return 0;
}

static void launch_app_window(const char *url) {
    char args[384];
    snprintf(args, sizeof(args), "--app=%s --window-size=1280,720", url);
    HINSTANCE h = ShellExecuteA(NULL, "open", "msedge.exe", args, NULL, SW_SHOWNORMAL);
    if ((INT_PTR)h > 32) return;
    h = ShellExecuteA(NULL, "open", "chrome.exe", args, NULL, SW_SHOWNORMAL);
    if ((INT_PTR)h > 32) return;
    ShellExecuteA(NULL, "open", url, NULL, NULL, SW_SHOWNORMAL);
}

int WINAPI WinMain(HINSTANCE hInst, HINSTANCE hPrev, LPSTR lpCmdLine, int nCmdShow) {
    (void)hInst; (void)hPrev; (void)lpCmdLine; (void)nCmdShow;
    InitializeCriticalSection(&g_save_cs);

    wchar_t self_path[MAX_PATH_LEN];
    DWORD len = GetModuleFileNameW(NULL, self_path, MAX_PATH_LEN);
    if (len == 0 || len >= MAX_PATH_LEN) {
        show_err("Не удалось определить путь к EXE.");
        return 1;
    }
    uint64_t sig = 0;
    if (extract_payload(self_path, &sig) != 0) return 1;
    init_save_path(sig);

    WSADATA wsa;
    if (WSAStartup(MAKEWORD(2, 2), &wsa) != 0) {
        show_err("Ошибка запуска сети (WinSock).");
        return 1;
    }

    g_listen_sock = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (g_listen_sock == INVALID_SOCKET) {
        WSACleanup();
        return 1;
    }
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = 0;
    if (bind(g_listen_sock, (struct sockaddr *)&addr, sizeof(addr)) != 0 ||
        listen(g_listen_sock, 32) != 0) {
        closesocket(g_listen_sock);
        WSACleanup();
        return 1;
    }
    int alen = sizeof(addr);
    getsockname(g_listen_sock, (struct sockaddr *)&addr, &alen);
    int port = ntohs(addr.sin_port);

    char url[128];
    snprintf(url, sizeof(url), "http://127.0.0.1:%d/index.html", port);
    g_last_activity = time(NULL);
    launch_app_window(url);

    while (InterlockedCompareExchange(&g_running, 1, 1) == 1) {
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(g_listen_sock, &rfds);
        struct timeval tv = { 1, 0 };
        int rc = select(0, &rfds, NULL, NULL, &tv);
        if (rc < 0) break;
        if (rc == 0) {
            if (difftime(time(NULL), g_last_activity) > 1800.0) break;
            continue;
        }
        SOCKET c = accept(g_listen_sock, NULL, NULL);
        if (c == INVALID_SOCKET) break;
        HANDLE th = CreateThread(NULL, 0, handle_client, (LPVOID)(uintptr_t)c, 0, NULL);
        if (th) CloseHandle(th);
        else closesocket(c);
    }

    if (g_listen_sock != INVALID_SOCKET) closesocket(g_listen_sock);
    DeleteCriticalSection(&g_save_cs);
    WSACleanup();
    return 0;
}
