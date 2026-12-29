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
#define MAX_PY_REQ_SIZE (2 * 1024 * 1024)
#define MAX_FILES 16384

static char g_game_dir[MAX_PATH_LEN];
static char g_save_path[MAX_PATH_LEN + 64];
static volatile LONG g_running = 1;
static volatile time_t g_last_activity = 0;
static CRITICAL_SECTION g_save_cs;
static CRITICAL_SECTION g_py_cs;
static SOCKET g_listen_sock = INVALID_SOCKET;

/* Persistent real CPython worker subprocess (bundled python_embed\python.exe or system python) */
static HANDLE g_py_proc = NULL;
static HANDLE g_py_stdin_wr = NULL;
static HANDLE g_py_stdout_rd = NULL;
static char *g_py_rx_buf = NULL;
static size_t g_py_rx_len = 0;
static size_t g_py_rx_cap = 0;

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
    for (char *p = tmp; *p; p++) if (*p == '/') *p = '\\';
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
    if (!fp) { show_err("Не удалось открыть файл игры."); return -1; }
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
    if (tlen == 0 || tlen >= sizeof(temp_base)) strcpy(temp_base, ".\\");
    snprintf(g_game_dir, sizeof(g_game_dir), "%sRenPocket_%016llx", temp_base, (unsigned long long)sig);
    ensure_dir_recursive_a(g_game_dir);

    _fseeki64(fp, (int64_t)payload_offset, SEEK_SET);
    uint8_t buf[65536];
    for (uint32_t i = 0; i < file_count; i++) {
        uint8_t len4[4];
        if (fread(len4, 1, 4, fp) != 4) { fclose(fp); return -1; }
        uint32_t path_len = read_u32_le(len4);
        if (path_len == 0 || path_len > 512) { fclose(fp); return -1; }
        char rel[516];
        if (fread(rel, 1, path_len, fp) != path_len) { fclose(fp); return -1; }
        rel[path_len] = '\0';
        uint8_t len8[8];
        if (fread(len8, 1, 8, fp) != 8) { fclose(fp); return -1; }
        uint64_t data_len = read_u64_le(len8);
        if (!is_safe_rel_path(rel)) { fclose(fp); return -1; }
        char out_path[MAX_PATH_LEN];
        int n = snprintf(out_path, sizeof(out_path), "%s\\%s", g_game_dir, rel);
        if (n < 0 || n >= (int)sizeof(out_path)) { fclose(fp); return -1; }
        for (char *p = out_path; *p; p++) if (*p == '/') *p = '\\';
        ensure_parent_dir_a(out_path);
        FILE *out = fopen(out_path, "wb");
        if (!out) { fclose(fp); return -1; }
        uint64_t remaining = data_len;
        while (remaining > 0) {
            size_t chunk = remaining > sizeof(buf) ? sizeof(buf) : (size_t)remaining;
            if (fread(buf, 1, chunk, fp) != chunk || fwrite(buf, 1, chunk, out) != chunk) {
                fclose(out); fclose(fp); return -1;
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

/* ---------- Persistent CPython worker (bundled embeddable Python 3.11 or system python) ---------- */
static void stop_python_worker(void) {
    if (g_py_stdin_wr) {
        const char *shut = "{\"op\":\"shutdown\"}\n";
        DWORD nw = 0;
        WriteFile(g_py_stdin_wr, shut, (DWORD)strlen(shut), &nw, NULL);
        CloseHandle(g_py_stdin_wr);
        g_py_stdin_wr = NULL;
    }
    if (g_py_stdout_rd) { CloseHandle(g_py_stdout_rd); g_py_stdout_rd = NULL; }
    if (g_py_proc) {
        WaitForSingleObject(g_py_proc, 500);
        TerminateProcess(g_py_proc, 0);
        CloseHandle(g_py_proc);
        g_py_proc = NULL;
    }
    free(g_py_rx_buf);
    g_py_rx_buf = NULL;
    g_py_rx_len = 0;
    g_py_rx_cap = 0;
}

static int start_python_worker_locked(void) {
    if (g_py_proc && g_py_stdin_wr && g_py_stdout_rd) return 0;

    char host_py[MAX_PATH_LEN + 32];
    snprintf(host_py, sizeof(host_py), "%s\\rnpk_py_host.py", g_game_dir);
    DWORD attr = GetFileAttributesA(host_py);
    if (attr == INVALID_FILE_ATTRIBUTES) return -1;

    char embed_py[MAX_PATH_LEN + 64];
    snprintf(embed_py, sizeof(embed_py), "%s\\python_embed\\python.exe", g_game_dir);
    int has_embed = (GetFileAttributesA(embed_py) != INVALID_FILE_ATTRIBUTES);

    SECURITY_ATTRIBUTES sa;
    sa.nLength = sizeof(sa);
    sa.bInheritHandle = TRUE;
    sa.lpSecurityDescriptor = NULL;

    HANDLE in_rd = NULL, in_wr = NULL, out_rd = NULL, out_wr = NULL;
    if (!CreatePipe(&in_rd, &in_wr, &sa, 0)) return -1;
    SetHandleInformation(in_wr, HANDLE_FLAG_INHERIT, 0);
    if (!CreatePipe(&out_rd, &out_wr, &sa, 0)) {
        CloseHandle(in_rd); CloseHandle(in_wr);
        return -1;
    }
    SetHandleInformation(out_rd, HANDLE_FLAG_INHERIT, 0);

    STARTUPINFOA si;
    PROCESS_INFORMATION pi;
    ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    si.dwFlags = STARTF_USESTDHANDLES;
    si.hStdInput = in_rd;
    si.hStdOutput = out_wr;
    HANDLE nul_h = CreateFileA("NUL", GENERIC_WRITE, FILE_SHARE_WRITE, &sa, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
    si.hStdError = (nul_h != INVALID_HANDLE_VALUE) ? nul_h : out_wr;
    ZeroMemory(&pi, sizeof(pi));

    char cmd[MAX_PATH_LEN * 3];
    if (has_embed) {
        snprintf(cmd, sizeof(cmd), "\"%s\" -u \"%s\" --stdio \"%s\"", embed_py, host_py, g_game_dir);
    } else {
        snprintf(cmd, sizeof(cmd), "python -u \"%s\" --stdio \"%s\"", host_py, g_game_dir);
    }

    BOOL ok = CreateProcessA(NULL, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL, g_game_dir, &si, &pi);
    if (!ok && !has_embed) {
        snprintf(cmd, sizeof(cmd), "py -3 -u \"%s\" --stdio \"%s\"", host_py, g_game_dir);
        ok = CreateProcessA(NULL, cmd, NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL, g_game_dir, &si, &pi);
    }

    CloseHandle(in_rd);
    CloseHandle(out_wr);
    if (nul_h != INVALID_HANDLE_VALUE) CloseHandle(nul_h);
    if (!ok) {
        CloseHandle(in_wr);
        CloseHandle(out_rd);
        return -1;
    }
    CloseHandle(pi.hThread);
    g_py_proc = pi.hProcess;
    g_py_stdin_wr = in_wr;
    g_py_stdout_rd = out_rd;
    return 0;
}

static char *read_py_line_locked(size_t *out_len) {
    for (;;) {
        for (size_t i = 0; i < g_py_rx_len; i++) {
            if (g_py_rx_buf[i] == '\n') {
                size_t line_len = i;
                while (line_len > 0 && g_py_rx_buf[line_len - 1] == '\r') line_len--;
                char *out = (char *)malloc(line_len + 1);
                if (!out) return NULL;
                memcpy(out, g_py_rx_buf, line_len);
                out[line_len] = '\0';
                size_t rem = g_py_rx_len - (i + 1);
                if (rem > 0) memmove(g_py_rx_buf, g_py_rx_buf + i + 1, rem);
                g_py_rx_len = rem;
                *out_len = line_len;
                return out;
            }
        }
        if (g_py_rx_len + 4096 > g_py_rx_cap) {
            size_t ncap = g_py_rx_cap == 0 ? 8192 : g_py_rx_cap * 2;
            if (ncap > 8 * 1024 * 1024) return NULL;
            char *nb = (char *)realloc(g_py_rx_buf, ncap);
            if (!nb) return NULL;
            g_py_rx_buf = nb;
            g_py_rx_cap = ncap;
        }
        DWORD nr = 0;
        if (!ReadFile(g_py_stdout_rd, g_py_rx_buf + g_py_rx_len, (DWORD)(g_py_rx_cap - g_py_rx_len), &nr, NULL) || nr == 0) {
            return NULL;
        }
        g_py_rx_len += (size_t)nr;
    }
}

static char *call_python_worker(const char *req_json, size_t req_len, size_t *out_len) {
    EnterCriticalSection(&g_py_cs);
    if (start_python_worker_locked() != 0) {
        LeaveCriticalSection(&g_py_cs);
        const char *err = "{\"ok\":false,\"error\":\"CPython не найден (нет python_embed\\\\python.exe и системного python)\"}";
        size_t el = strlen(err);
        char *c = (char *)malloc(el + 1);
        if (c) memcpy(c, err, el + 1);
        *out_len = el;
        return c;
    }

    char *line = (char *)malloc(req_len + 2);
    if (!line) { LeaveCriticalSection(&g_py_cs); return NULL; }
    size_t k = 0;
    for (size_t i = 0; i < req_len; i++) {
        if (req_json[i] != '\n' && req_json[i] != '\r') line[k++] = req_json[i];
    }
    line[k++] = '\n';
    line[k] = '\0';

    DWORD nw = 0;
    BOOL wok = WriteFile(g_py_stdin_wr, line, (DWORD)k, &nw, NULL) && nw == (DWORD)k;
    free(line);
    if (!wok) {
        stop_python_worker();
        LeaveCriticalSection(&g_py_cs);
        const char *err = "{\"ok\":false,\"error\":\"Потеряна связь с процессом CPython\"}";
        size_t el = strlen(err);
        char *c = (char *)malloc(el + 1);
        if (c) memcpy(c, err, el + 1);
        *out_len = el;
        return c;
    }

    char *resp = read_py_line_locked(out_len);
    if (!resp) {
        stop_python_worker();
        LeaveCriticalSection(&g_py_cs);
        const char *err = "{\"ok\":false,\"error\":\"Процесс CPython завершился с ошибкой\"}";
        size_t el = strlen(err);
        char *c = (char *)malloc(el + 1);
        if (c) memcpy(c, err, el + 1);
        *out_len = el;
        return c;
    }
    LeaveCriticalSection(&g_py_cs);
    return resp;
}

/* ---------- HTTP helpers ---------- */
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
    if (ends_with_ci(path, ".rpy") || ends_with_ci(path, ".py") || ends_with_ci(path, ".txt")) return "text/plain; charset=utf-8";
    if (ends_with_ci(path, ".png")) return "image/png";
    if (ends_with_ci(path, ".jpg") || ends_with_ci(path, ".jpeg")) return "image/jpeg";
    if (ends_with_ci(path, ".webp")) return "image/webp";
    if (ends_with_ci(path, ".gif")) return "image/gif";
    if (ends_with_ci(path, ".svg")) return "image/svg+xml";
    if (ends_with_ci(path, ".mp3")) return "audio/mpeg";
    if (ends_with_ci(path, ".ogg")) return "audio/ogg";
    if (ends_with_ci(path, ".wav")) return "audio/wav";
    if (ends_with_ci(path, ".m4a")) return "audio/mp4";
    if (ends_with_ci(path, ".mp4")) return "video/mp4";
    if (ends_with_ci(path, ".webm")) return "video/webm";
    if (ends_with_ci(path, ".ttf")) return "font/ttf";
    if (ends_with_ci(path, ".otf")) return "font/otf";
    if (ends_with_ci(path, ".woff")) return "font/woff";
    if (ends_with_ci(path, ".woff2")) return "font/woff2";
    return "application/octet-stream";
}

static const char *str_find_ci(const char *haystack, const char *needle) {
    size_t nlen = strlen(needle);
    if (nlen == 0) return haystack;
    for (const char *p = haystack; *p; p++) if (_strnicmp(p, needle, nlen) == 0) return p;
    return NULL;
}

static void url_decode(const char *src, char *dst, size_t dst_size) {
    size_t i = 0;
    while (*src && i + 1 < dst_size) {
        if (*src == '%' && isxdigit((unsigned char)src[1]) && isxdigit((unsigned char)src[2])) {
            char hex[3] = { src[1], src[2], '\0' };
            dst[i++] = (char)strtol(hex, NULL, 16);
            src += 3;
        } else if (*src == '+') { dst[i++] = ' '; src++; }
        else dst[i++] = *src++;
    }
    dst[i] = '\0';
}

static int send_all(SOCKET s, const void *data, size_t len) {
    const char *p = (const char *)data;
    while (len > 0) {
        int chunk = len > 65536 ? 65536 : (int)len;
        int n = send(s, p, chunk, 0);
        if (n <= 0) return -1;
        p += n; len -= (size_t)n;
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

static char *read_http_body(SOCKET s, const char *header_buf, size_t total, const char *header_end, size_t max_len, size_t *out_len) {
    size_t content_len = 0;
    const char *cl = str_find_ci(header_buf, "\r\nContent-Length:");
    if (cl) content_len = (size_t)_strtoui64(cl + 17, NULL, 10);
    if (content_len > max_len) return NULL;
    const char *body_start = header_end + 4;
    size_t already = total - (size_t)(body_start - header_buf);
    char *body = (char *)malloc(content_len + 1);
    if (!body) return NULL;
    size_t copied = already > content_len ? content_len : already;
    if (copied > 0) memcpy(body, body_start, copied);
    while (copied < content_len) {
        int n = recv(s, body + copied, (int)(content_len - copied), 0);
        if (n <= 0) break;
        copied += (size_t)n;
    }
    body[copied] = '\0';
    *out_len = copied;
    return body;
}

static DWORD WINAPI handle_client(LPVOID arg) {
    SOCKET s = (SOCKET)(uintptr_t)arg;
    g_last_activity = time(NULL);

    char header_buf[16384];
    size_t total = 0;
    char *header_end = NULL;
    while (total < sizeof(header_buf) - 1) {
        int n = recv(s, header_buf + total, (int)(sizeof(header_buf) - 1 - total), 0);
        if (n <= 0) { closesocket(s); return 0; }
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
    if (sscanf(header_buf, "%15s %1023s", method, raw_url) != 2) { closesocket(s); return 0; }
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
    if (strcmp(decoded, "/__py") == 0 && strcmp(method, "POST") == 0) {
        size_t body_len = 0;
        char *body = read_http_body(s, header_buf, total, header_end, MAX_PY_REQ_SIZE, &body_len);
        if (!body) {
            send_simple(s, "413 Payload Too Large", "text/plain", "Too large", 9);
            closesocket(s);
            return 0;
        }
        size_t out_len = 0;
        char *resp = call_python_worker(body, body_len, &out_len);
        free(body);
        if (resp) {
            send_simple(s, "200 OK", "application/json; charset=utf-8", resp, out_len);
            free(resp);
        } else {
            const char *err = "{\"ok\":false,\"error\":\"Ошибка памяти\"}";
            send_simple(s, "500 Internal Server Error", "application/json", err, strlen(err));
        }
        closesocket(s);
        return 0;
    }
    if (strcmp(decoded, "/__save") == 0 && strcmp(method, "GET") == 0) {
        EnterCriticalSection(&g_save_cs);
        FILE *fp = fopen(g_save_path, "rb");
        if (!fp) {
            LeaveCriticalSection(&g_save_cs);
            send_simple(s, "200 OK", "application/json", "{}", 2);
            closesocket(s); return 0;
        }
        fseek(fp, 0, SEEK_END);
        long sz = ftell(fp);
        fseek(fp, 0, SEEK_SET);
        if (sz <= 0 || sz > MAX_SAVE_SIZE) {
            fclose(fp); LeaveCriticalSection(&g_save_cs);
            send_simple(s, "200 OK", "application/json", "{}", 2);
            closesocket(s); return 0;
        }
        char *data = (char *)malloc((size_t)sz);
        if (!data || fread(data, 1, (size_t)sz, fp) != (size_t)sz) {
            free(data); fclose(fp); LeaveCriticalSection(&g_save_cs);
            send_simple(s, "200 OK", "application/json", "{}", 2);
            closesocket(s); return 0;
        }
        fclose(fp); LeaveCriticalSection(&g_save_cs);
        send_simple(s, "200 OK", "application/json", data, (size_t)sz);
        free(data); closesocket(s); return 0;
    }
    if (strcmp(decoded, "/__save") == 0 && strcmp(method, "POST") == 0) {
        size_t body_len = 0;
        char *body = read_http_body(s, header_buf, total, header_end, MAX_SAVE_SIZE, &body_len);
        if (!body) {
            send_simple(s, "413 Payload Too Large", "text/plain", "Too large", 9);
            closesocket(s); return 0;
        }
        EnterCriticalSection(&g_save_cs);
        char tmp_path[MAX_PATH_LEN + 80];
        snprintf(tmp_path, sizeof(tmp_path), "%s.tmp", g_save_path);
        FILE *fp = fopen(tmp_path, "wb");
        if (fp) {
            fwrite(body, 1, body_len, fp);
            fclose(fp);
            MoveFileExA(tmp_path, g_save_path, MOVEFILE_REPLACE_EXISTING);
        }
        LeaveCriticalSection(&g_save_cs);
        free(body);
        const char *ok = "{\"ok\":true}";
        send_simple(s, "200 OK", "application/json", ok, strlen(ok));
        closesocket(s); return 0;
    }

    const char *rel = decoded[0] == '/' ? decoded + 1 : decoded;
    if (!rel[0]) rel = "index.html";
    if (!is_safe_rel_path(rel)) {
        send_simple(s, "403 Forbidden", "text/plain", "Forbidden", 9);
        closesocket(s); return 0;
    }
    char file_path[MAX_PATH_LEN];
    int n = snprintf(file_path, sizeof(file_path), "%s\\%s", g_game_dir, rel);
    if (n < 0 || n >= (int)sizeof(file_path)) {
        send_simple(s, "404 Not Found", "text/plain", "Not Found", 9);
        closesocket(s); return 0;
    }
    for (char *p = file_path; *p; p++) if (*p == '/') *p = '\\';
    FILE *fp = fopen(file_path, "rb");
    if (!fp) {
        send_simple(s, "404 Not Found", "text/plain", "Not Found", 9);
        closesocket(s); return 0;
    }
    _fseeki64(fp, 0, SEEK_END);
    int64_t fsz = _ftelli64(fp);
    _fseeki64(fp, 0, SEEK_SET);
    if (fsz < 0) {
        fclose(fp);
        send_simple(s, "404 Not Found", "text/plain", "Not Found", 9);
        closesocket(s); return 0;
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
    InitializeCriticalSection(&g_py_cs);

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
    if (g_listen_sock == INVALID_SOCKET) { WSACleanup(); return 1; }
    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = 0;
    if (bind(g_listen_sock, (struct sockaddr *)&addr, sizeof(addr)) != 0 ||
        listen(g_listen_sock, 32) != 0) {
        closesocket(g_listen_sock); WSACleanup(); return 1;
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

    EnterCriticalSection(&g_py_cs);
    stop_python_worker();
    LeaveCriticalSection(&g_py_cs);
    if (g_listen_sock != INVALID_SOCKET) closesocket(g_listen_sock);
    DeleteCriticalSection(&g_py_cs);
    DeleteCriticalSection(&g_save_cs);
    WSACleanup();
    return 0;
}
