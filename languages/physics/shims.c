// The C library functions Box3D mentions, for languages that do not bring a C library.
// All are weak, so anything a language does supply wins. The game never reaches most of them.
#include <stdarg.h>
#include <stddef.h>
#define WEAK __attribute__((weak))

double gl_now(void);
WEAK double emscripten_get_now(void) { return gl_now(); }
WEAK void* aligned_alloc(size_t align, size_t size) { (void)align; (void)size; __builtin_trap(); }

WEAK int vsnprintf(char* s, size_t n, const char* f, va_list a) { (void)f; (void)a; if (n) s[0] = 0; return 0; }
WEAK int snprintf(char* s, size_t n, const char* f, ...) { (void)f; if (n) s[0] = 0; return 0; }
WEAK int iprintf(const char* f, ...) { (void)f; return 0; }
WEAK int fiprintf(void* o, const char* f, ...) { (void)o; (void)f; return 0; }
WEAK int __small_fprintf(void* o, const char* f, ...) { (void)o; (void)f; return 0; }
WEAK int fscanf(void* i, const char* f, ...) { (void)i; (void)f; return 0; }
WEAK int puts(const char* s) { (void)s; return 0; }
WEAK void* fopen(const char* p, const char* m) { (void)p; (void)m; return 0; }
WEAK int fclose(void* f) { (void)f; return 0; }
WEAK size_t fread(void* p, size_t s, size_t n, void* f) { (void)p; (void)s; (void)n; (void)f; return 0; }
WEAK size_t fwrite(const void* p, size_t s, size_t n, void* f) { (void)p; (void)s; (void)n; (void)f; return 0; }
WEAK int fseek(void* f, long o, int w) { (void)f; (void)o; (void)w; return -1; }
WEAK long ftell(void* f) { (void)f; return -1; }

WEAK size_t strlen(const char* s) { size_t n = 0; while (s[n]) n++; return n; }
WEAK int strcmp(const char* a, const char* b) { while (*a && *a == *b) a++, b++; return (unsigned char)*a - (unsigned char)*b; }
WEAK char* strncpy(char* d, const char* s, size_t n) { size_t i = 0; for (; i < n && s[i]; i++) d[i] = s[i]; for (; i < n; i++) d[i] = 0; return d; }

// One thread, so locks and semaphores have nothing to do.
WEAK int nanosleep(const void* a, void* b) { (void)a; (void)b; return 0; }
WEAK int sched_yield(void) { return 0; }
WEAK int pthread_create(void* t, const void* a, void* (*f)(void*), void* x) { (void)t; (void)a; (void)f; (void)x; return 1; }
WEAK int pthread_join(void* t, void** r) { (void)t; (void)r; return 0; }
WEAK int pthread_mutex_init(void* m, const void* a) { (void)m; (void)a; return 0; }
WEAK int pthread_mutex_destroy(void* m) { (void)m; return 0; }
WEAK int pthread_mutex_lock(void* m) { (void)m; return 0; }
WEAK int pthread_mutex_unlock(void* m) { (void)m; return 0; }
WEAK int sem_init(void* s, int shared, unsigned v) { (void)s; (void)shared; (void)v; return 0; }
WEAK int sem_destroy(void* s) { (void)s; return 0; }
WEAK int sem_wait(void* s) { (void)s; return 0; }
WEAK int sem_post(void* s) { (void)s; return 0; }
