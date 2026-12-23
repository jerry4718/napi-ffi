#include <string>

typedef int (*IntCallback)(int);

extern "C" int add_i32(int a, int b) {
  return a + b;
}

extern "C" int call_int_callback(IntCallback callback, int value) {
  return callback(value);
}

extern "C" const char* concatenateStrings(const char* a, const char* b) {
  static thread_local std::string result;
  result.assign(a);
  result.append(b);
  return result.c_str();
}
