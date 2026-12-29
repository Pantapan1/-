#define _POSIX_C_SOURCE 200809L
#include <arpa/inet.h>
#include <ctype.h>
#include <errno.h>
#include <netinet/in.h>
#include <pthread.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/select.h>
#include <sys/socket.h>
#include <sys/time.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

#define MAGIC_STR "RNPKDATA"
#define FOOTER_SIZE 28
#define MAX_PATH_LEN 1024
#define MAX_SAVE_SIZE (4 * 1024 * 1024)
#define MAX_FILES 8192

static char g_game_dir[MAX_PATH_LEN];
static char g_save_path[MAX_PATH_LEN + 64];
static volatile int g_running = 1;
static volatile time_t g_last_activity = 0;
static pthread_mutex_t g_save_mutex = PTHREAD_MUTEX_INITIALIZER;
static int g_listen_fd = -1;

static uint32_t read_u32_le(const uint8_t *p) {
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) | ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static uint64_t read_u64_le(const uint8_t *p) {
    return (uint64_t)p[0] | ((uint64_t)p[1] << 8) | ((uint64_t)p[2] << 16) | ((uint64_t)p[3] << 24)
         | ((uint64_t)p[4] << 32) | ((uint64_t)p[5] << 40) | ((uint64_t)p[6] << 48) | ((uint64_t)p[7] << 56);
}

static int ensure_dir_recursive(const char *path) {
    char tmp[MAX_PATH_LEN];
    size_t len = strlen(path);
    if (len == 0 || len >= MAX_PATH_LEN) return -1;
    memcpy(tmp, path, len + 1);
    for (char *p = tmp + 1; *p; p++) {
        if (*p == '/') {
            *p = '\0';
            if (mkdir(tmp, 0755) != 0 && errno != EEXIST) return -1;
            *p = '/';
        }
    }
    if (mkdir(tmp, 0755) != 0 && errno != EEXIST) return -1;
    return 0;
}

static int ensure_parent_dir(const char *filepath) {
    char tmp[MAX_PATH_LEN];
    size_t len = strlen(filepath);
    if (len == 0 || len >= MAX_PATH_LEN) return -1;
    memcpy(tmp, filepath, len + 1);
    char *slash = strrchr(tmp, '/');
    if (!slash || slash == tmp) return 0;
    *slash = '\0';
    return ensure_dir_recursive(tmp);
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

static uint64_t fnv1a_file_sig(const char *path, uint64_t size) {
    uint64_t h = 1469598103934665603ULL;
    h ^= size;
    h *= 1099511628211ULL;
    for (const char *p = path; *p; p++) {
        h ^= (unsigned char)(*p);
        h *= 1099511628211ULL;
    }
    return h;
}

static int extract_payload(const char *self_path) {
    FILE *fp = fopen(self_path, "rb");
    if (!fp) {
        fprintf(stderr, "Не удалось открыть бинарник: %s\n", self_path);
        return -1;
    }
    if (fseek(fp, 0, SEEK_END) != 0) {
        fclose(fp);
        return -1;
    }
    long end_pos = ftell(fp);
    if (end_pos < FOOTER_SIZE) {
        fprintf(stderr, "Игровые данные не найдены (файл слишком мал).\n");
        fclose(fp);
        return -1;
    }
    if (fseek(fp, end_pos - FOOTER_SIZE, SEEK_SET) != 0) {
        fclose(fp);
        return -1;
    }
    uint8_t footer[FOOTER_SIZE];
    if (fread(footer, 1, FOOTER_SIZE, fp) != FOOTER_SIZE) {
        fclose(fp);
        return -1;
    }
    if (memcmp(footer + 20, MAGIC_STR, 8) != 0) {
        fprintf(stderr, "Ошибка: в этом исполняемом файле нет упакованного проекта RenPocket (RNPKDATA).\n");
        fclose(fp);
        return -1;
    }
    uint32_t file_count = read_u32_le(footer);
    uint64_t payload_offset = read_u64_le(footer + 4);
    uint64_t payload_size = read_u64_le(footer + 12);

    if (file_count == 0 || file_count > MAX_FILES ||
        payload_offset + payload_size + FOOTER_SIZE != (uint64_t)end_pos) {
        fprintf(stderr, "Ошибка целостности архива игры.\n");
        fclose(fp);
        return -1;
    }

    uint64_t sig = fnv1a_file_sig(self_path, (uint64_t)end_pos);
    snprintf(g_game_dir, sizeof(g_game_dir), "/tmp/renpocket_%016llx", (unsigned long long)sig);
    if (ensure_dir_recursive(g_game_dir) != 0) {
        fclose(fp);
        return -1;
    }

    if (fseek(fp, (long)payload_offset, SEEK_SET) != 0) {
        fclose(fp);
        return -1;
    }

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
        int n = snprintf(out_path, sizeof(out_path), "%s/%s", g_game_dir, rel);
        if (n < 0 || n >= (int)sizeof(out_path)) {
            fclose(fp);
            return -1;
        }
        if (ensure_parent_dir(out_path) != 0) {
            fclose(fp);
            return -1;
        }
        FILE *out = fopen(out_path, "wb");
        if (!out) {
            fclose(fp);
            return -1;
        }
        uint64_t remaining = data_len;
        while (remaining > 0) {
            size_t chunk = remaining > sizeof(buf) ? sizeof(buf) : (size_t)remaining;
            if (fread(buf, 1, chunk, fp) != chunk) {
                fclose(out);
                fclose(fp);
                return -1;
            }
            if (fwrite(buf, 1, chunk, out) != chunk) {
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
    snprintf(ppath, sizeof(ppath), "%s/project.json", g_game_dir);
    FILE *fp = fopen(ppath, "rb");
    if (fp) {
        char head[2048];
        size_t nr = fread(head, 1, sizeof(head) - 1, fp);
        head[nr] = '\0';
        fclose(fp);
        char *id_key = strstr(head, "\"id\"");
        if (id_key) {
            char *colon = strchr(id_key, ':');
            if (colon) {
                char *q1 = strchr(colon, '"');
                if (q1) {
                    q1++;
                    size_t k = 0;
                    char tmp[64];
                    while (*q1 && *q1 != '"' && k < sizeof(tmp) - 1) {
                        unsigned char ch = (unsigned char)*q1;
                        if (isalnum(ch) || ch == '_' || ch == '-') {
                            tmp[k++] = (char)ch;
                        }
                        q1++;
                    }
                    tmp[k] = '\0';
                    if (k > 0) {
                        snprintf(game_id, sizeof(game_id), "%s", tmp);
                    }
                }
            }
        }
    }

    const char *home = getenv("HOME");
    if (!home || !home[0]) home = "/tmp";
    char save_dir[MAX_PATH_LEN + 16];
    snprintf(save_dir, sizeof(save_dir), "%s/.local/share/renpocket/%s", home, game_id);
    ensure_dir_recursive(save_dir);
    snprintf(g_save_path, sizeof(g_save_path), "%s/saves.json", save_dir);
}

static const char *mime_for_path(const char *path) {
    const char *dot = strrchr(path, '.');
    if (!dot) return "application/octet-stream";
    if (strcasecmp(dot, ".html") == 0 || strcasecmp(dot, ".htm") == 0) return "text/html; charset=utf-8";
    if (strcasecmp(dot, ".js") == 0 || strcasecmp(dot, ".mjs") == 0) return "application/javascript; charset=utf-8";
    if (strcasecmp(dot, ".css") == 0) return "text/css; charset=utf-8";
    if (strcasecmp(dot, ".json") == 0) return "application/json; charset=utf-8";
    if (strcasecmp(dot, ".rpy") == 0 || strcasecmp(dot, ".txt") == 0) return "text/plain; charset=utf-8";
    if (strcasecmp(dot, ".png") == 0) return "image/png";
    if (strcasecmp(dot, ".jpg") == 0 || strcasecmp(dot, ".jpeg") == 0) return "image/jpeg";
    if (strcasecmp(dot, ".webp") == 0) return "image/webp";
    if (strcasecmp(dot, ".gif") == 0) return "image/gif";
    if (strcasecmp(dot, ".svg") == 0) return "image/svg+xml";
    if (strcasecmp(dot, ".mp3") == 0) return "audio/mpeg";
    if (strcasecmp(dot, ".ogg") == 0) return "audio/ogg";
    if (strcasecmp(dot, ".wav") == 0) return "audio/wav";
    if (strcasecmp(dot, ".m4a") == 0) return "audio/mp4";
    if (strcasecmp(dot, ".woff2") == 0) return "font/woff2";
    return "application/octet-stream";
}

static const char *str_find_ci(const char *haystack, const char *needle) {
    size_t nlen = strlen(needle);
    if (nlen == 0) return haystack;
    for (const char *p = haystack; *p; p++) {
        if (strncasecmp(p, needle, nlen) == 0) return p;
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

static int send_all(int fd, const void *data, size_t len) {
    const uint8_t *p = (const uint8_t *)data;
    while (len > 0) {
        ssize_t n = send(fd, p, len, MSG_NOSIGNAL);
        if (n <= 0) return -1;
        p += n;
        len -= (size_t)n;
    }
    return 0;
}

static void send_simple(int fd, const char *status, const char *ctype, const char *body, size_t body_len) {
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
    send_all(fd, header, (size_t)hlen);
    if (body_len > 0) send_all(fd, body, body_len);
}

static void *handle_client(void *arg) {
    int fd = *(int *)arg;
    free(arg);
    g_last_activity = time(NULL);

    char header_buf[16384];
    size_t total = 0;
    char *header_end = NULL;
    while (total < sizeof(header_buf) - 1) {
        ssize_t n = recv(fd, header_buf + total, sizeof(header_buf) - 1 - total, 0);
        if (n <= 0) {
            close(fd);
            return NULL;
        }
        total += (size_t)n;
        header_buf[total] = '\0';
        header_end = strstr(header_buf, "\r\n\r\n");
        if (header_end) break;
    }
    if (!header_end) {
        send_simple(fd, "400 Bad Request", "text/plain", "Bad Request", 11);
        close(fd);
        return NULL;
    }

    char method[16] = {0}, raw_url[1024] = {0};
    if (sscanf(header_buf, "%15s %1023s", method, raw_url) != 2) {
        close(fd);
        return NULL;
    }

    char *qmark = strchr(raw_url, '?');
    if (qmark) *qmark = '\0';

    char decoded[1024];
    url_decode(raw_url, decoded, sizeof(decoded));

    if (strcmp(decoded, "/__quit") == 0 && strcmp(method, "POST") == 0) {
        const char *ok = "{\"ok\":true}";
        send_simple(fd, "200 OK", "application/json", ok, strlen(ok));
        close(fd);
        g_running = 0;
        if (g_listen_fd >= 0) shutdown(g_listen_fd, SHUT_RDWR);
        return NULL;
    }

    if (strcmp(decoded, "/__ping") == 0) {
        const char *ok = "{\"ok\":true}";
        send_simple(fd, "200 OK", "application/json", ok, strlen(ok));
        close(fd);
        return NULL;
    }

    if (strcmp(decoded, "/__save") == 0 && strcmp(method, "GET") == 0) {
        pthread_mutex_lock(&g_save_mutex);
        FILE *fp = fopen(g_save_path, "rb");
        if (!fp) {
            pthread_mutex_unlock(&g_save_mutex);
            send_simple(fd, "200 OK", "application/json", "{}", 2);
            close(fd);
            return NULL;
        }
        fseek(fp, 0, SEEK_END);
        long sz = ftell(fp);
        fseek(fp, 0, SEEK_SET);
        if (sz <= 0 || sz > MAX_SAVE_SIZE) {
            fclose(fp);
            pthread_mutex_unlock(&g_save_mutex);
            send_simple(fd, "200 OK", "application/json", "{}", 2);
            close(fd);
            return NULL;
        }
        char *data = malloc((size_t)sz);
        if (!data || fread(data, 1, (size_t)sz, fp) != (size_t)sz) {
            free(data);
            fclose(fp);
            pthread_mutex_unlock(&g_save_mutex);
            send_simple(fd, "200 OK", "application/json", "{}", 2);
            close(fd);
            return NULL;
        }
        fclose(fp);
        pthread_mutex_unlock(&g_save_mutex);
        send_simple(fd, "200 OK", "application/json", data, (size_t)sz);
        free(data);
        close(fd);
        return NULL;
    }

    if (strcmp(decoded, "/__save") == 0 && strcmp(method, "POST") == 0) {
        size_t content_len = 0;
        const char *cl = str_find_ci(header_buf, "\r\nContent-Length:");
        if (cl) content_len = (size_t)strtoull(cl + 17, NULL, 10);
        if (content_len > MAX_SAVE_SIZE) {
            send_simple(fd, "413 Payload Too Large", "text/plain", "Too large", 9);
            close(fd);
            return NULL;
        }
        char *body_start = header_end + 4;
        size_t already = total - (size_t)(body_start - header_buf);
        char *body = malloc(content_len + 1);
        if (!body) {
            close(fd);
            return NULL;
        }
        size_t copied = already > content_len ? content_len : already;
        if (copied > 0) memcpy(body, body_start, copied);
        while (copied < content_len) {
            ssize_t n = recv(fd, body + copied, content_len - copied, 0);
            if (n <= 0) break;
            copied += (size_t)n;
        }
        body[copied] = '\0';

        pthread_mutex_lock(&g_save_mutex);
        char tmp_path[MAX_PATH_LEN + 80];
        snprintf(tmp_path, sizeof(tmp_path), "%s.tmp", g_save_path);
        FILE *fp = fopen(tmp_path, "wb");
        if (fp) {
            fwrite(body, 1, copied, fp);
            fclose(fp);
            rename(tmp_path, g_save_path);
        }
        pthread_mutex_unlock(&g_save_mutex);
        free(body);

        const char *ok = "{\"ok\":true}";
        send_simple(fd, "200 OK", "application/json", ok, strlen(ok));
        close(fd);
        return NULL;
    }

    const char *rel = decoded[0] == '/' ? decoded + 1 : decoded;
    if (!rel[0]) rel = "index.html";
    if (!is_safe_rel_path(rel)) {
        send_simple(fd, "403 Forbidden", "text/plain", "Forbidden", 9);
        close(fd);
        return NULL;
    }

    char file_path[MAX_PATH_LEN];
    int n = snprintf(file_path, sizeof(file_path), "%s/%s", g_game_dir, rel);
    if (n < 0 || n >= (int)sizeof(file_path)) {
        send_simple(fd, "404 Not Found", "text/plain", "Not Found", 9);
        close(fd);
        return NULL;
    }

    FILE *fp = fopen(file_path, "rb");
    if (!fp) {
        send_simple(fd, "404 Not Found", "text/plain", "Not Found", 9);
        close(fd);
        return NULL;
    }
    struct stat st;
    if (fstat(fileno(fp), &st) != 0 || !S_ISREG(st.st_mode)) {
        fclose(fp);
        send_simple(fd, "404 Not Found", "text/plain", "Not Found", 9);
        close(fd);
        return NULL;
    }
    size_t fsize = (size_t)st.st_size;
    char hdr[512];
    int hlen = snprintf(
        hdr, sizeof(hdr),
        "HTTP/1.1 200 OK\r\n"
        "Content-Type: %s\r\n"
        "Content-Length: %zu\r\n"
        "Cache-Control: no-cache\r\n"
        "Connection: close\r\n\r\n",
        mime_for_path(file_path), fsize
    );
    send_all(fd, hdr, (size_t)hlen);
    uint8_t buf[65536];
    size_t nr;
    while ((nr = fread(buf, 1, sizeof(buf), fp)) > 0) {
        if (send_all(fd, buf, nr) != 0) break;
    }
    fclose(fp);
    close(fd);
    return NULL;
}

static void launch_browser(const char *url) {
    pid_t pid = fork();
    if (pid != 0) return;

    char app_arg[256];
    snprintf(app_arg, sizeof(app_arg), "--app=%s", url);

    const char *app_browsers[] = {
        "chromium", "chromium-browser", "google-chrome", "brave-browser", "microsoft-edge", NULL
    };
    for (int i = 0; app_browsers[i]; i++) {
        execlp(app_browsers[i], app_browsers[i], app_arg, "--window-size=1280,720", (char *)NULL);
    }
    execlp("firefox", "firefox", url, (char *)NULL);
    execlp("xdg-open", "xdg-open", url, (char *)NULL);
    _exit(127);
}

static void on_signal(int sig) {
    (void)sig;
    g_running = 0;
    if (g_listen_fd >= 0) shutdown(g_listen_fd, SHUT_RDWR);
}

int main(int argc, char **argv) {
    int headless_test = 0;
    for (int i = 1; i < argc; i++) {
        if (strcmp(argv[i], "--headless-test") == 0) headless_test = 1;
    }

    signal(SIGINT, on_signal);
    signal(SIGTERM, on_signal);
    signal(SIGPIPE, SIG_IGN);

    char self_path[MAX_PATH_LEN];
    ssize_t sl = readlink("/proc/self/exe", self_path, sizeof(self_path) - 1);
    if (sl <= 0) {
        fprintf(stderr, "Не удалось определить путь к исполняемому файлу.\n");
        return 1;
    }
    self_path[sl] = '\0';

    struct stat st;
    if (stat(self_path, &st) != 0) return 1;
    if (extract_payload(self_path) != 0) return 1;
    init_save_path(fnv1a_file_sig(self_path, (uint64_t)st.st_size));

    g_listen_fd = socket(AF_INET, SOCK_STREAM, 0);
    if (g_listen_fd < 0) return 1;
    int opt = 1;
    setsockopt(g_listen_fd, SOL_SOCKET, SO_REUSEADDR, &opt, sizeof(opt));

    struct sockaddr_in addr;
    memset(&addr, 0, sizeof(addr));
    addr.sin_family = AF_INET;
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    addr.sin_port = 0;
    if (bind(g_listen_fd, (struct sockaddr *)&addr, sizeof(addr)) != 0) return 1;
    socklen_t alen = sizeof(addr);
    if (getsockname(g_listen_fd, (struct sockaddr *)&addr, &alen) != 0) return 1;
    int port = ntohs(addr.sin_port);
    if (listen(g_listen_fd, 32) != 0) return 1;

    char url[128];
    snprintf(url, sizeof(url), "http://127.0.0.1:%d/index.html", port);
    printf("RenPocket Linux Runner: %s\n", url);
    fflush(stdout);

    g_last_activity = time(NULL);
    if (!headless_test) {
        launch_browser(url);
    }

    while (g_running) {
        fd_set rfds;
        FD_ZERO(&rfds);
        FD_SET(g_listen_fd, &rfds);
        struct timeval tv = { 1, 0 };
        int rc = select(g_listen_fd + 1, &rfds, NULL, NULL, &tv);
        if (rc < 0) {
            if (errno == EINTR) continue;
            break;
        }
        if (rc == 0) {
            if (difftime(time(NULL), g_last_activity) > 1800.0) {
                break;
            }
            continue;
        }
        int cfd = accept(g_listen_fd, NULL, NULL);
        if (cfd < 0) {
            if (!g_running) break;
            continue;
        }
        int *pfd = malloc(sizeof(int));
        if (!pfd) {
            close(cfd);
            continue;
        }
        *pfd = cfd;
        pthread_t th;
        pthread_attr_t attr;
        pthread_attr_init(&attr);
        pthread_attr_setdetachstate(&attr, PTHREAD_CREATE_DETACHED);
        if (pthread_create(&th, &attr, handle_client, pfd) != 0) {
            free(pfd);
            close(cfd);
        }
        pthread_attr_destroy(&attr);
    }

    close(g_listen_fd);
    return 0;
}
