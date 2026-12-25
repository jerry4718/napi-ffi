use std::ffi::{c_char, c_void, CStr};
use std::mem::size_of;
use std::ptr;
use std::sync::atomic::{AtomicI32, Ordering};

#[cfg(all(target_os = "linux", feature = "deny-executable-memory"))]
mod deny_executable_memory;

type PointerUnaryFunction = unsafe extern "C" fn(i32) -> i32;
type PointerTestMethod = unsafe extern "C" fn(*mut PointerTestObject, i32) -> i32;

unsafe extern "C" fn pointer_increment(value: i32) -> i32 {
  value.wrapping_add(1)
}

#[repr(C)]
pub struct PointerTestObject {
  vtable: *const PointerTestMethod,
  base: i32,
}

unsafe impl Sync for PointerTestObject {}

unsafe extern "C" fn pointer_object_add(object: *mut PointerTestObject, value: i32) -> i32 {
  unsafe { (*object).base }.wrapping_add(value)
}

static POINTER_TEST_OBJECT_VTABLE: [PointerTestMethod; 1] = [pointer_object_add];
static POINTER_TEST_OBJECT: PointerTestObject = PointerTestObject {
  vtable: POINTER_TEST_OBJECT_VTABLE.as_ptr(),
  base: 40,
};

#[unsafe(no_mangle)]
pub extern "C" fn get_pointer_size() -> u32 {
  size_of::<usize>() as u32
}

#[unsafe(no_mangle)]
pub extern "C" fn get_function_pointer() -> Option<PointerUnaryFunction> {
  Some(pointer_increment)
}

#[unsafe(no_mangle)]
pub extern "C" fn get_pointer_test_object() -> *mut PointerTestObject {
  &POINTER_TEST_OBJECT as *const PointerTestObject as *mut PointerTestObject
}

#[unsafe(no_mangle)]
pub extern "C" fn pointer_string_lengths(first: *const c_char, second: *const c_char) -> u64 {
  unsafe {
    CStr::from_ptr(first)
      .to_bytes()
      .len()
      .wrapping_add(CStr::from_ptr(second).to_bytes().len()) as u64
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn noop_void() {}

#[unsafe(no_mangle)]
pub extern "C" fn add_i8(a: i8, b: i8) -> i8 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn add_u8(a: u8, b: u8) -> u8 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn add_i16(a: i16, b: i16) -> i16 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn add_u16(a: u16, b: u16) -> u16 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn add_i32(a: i32, b: i32) -> i32 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn add_u32(a: u32, b: u32) -> u32 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn add_i64(a: i64, b: i64) -> i64 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn add_u64(a: u64, b: u64) -> u64 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn identity_i32(value: i32) -> i32 {
  value
}

#[unsafe(no_mangle)]
pub extern "C" fn identity_i64(value: i64) -> i64 {
  value
}

#[unsafe(no_mangle)]
pub extern "C" fn identity_u64(value: u64) -> u64 {
  value
}

#[unsafe(no_mangle)]
pub extern "C" fn identity_i64_fallback(
  _pointer: *mut c_void,
  value: i64,
  _callback: Option<unsafe extern "C" fn()>,
) -> i64 {
  value
}

#[unsafe(no_mangle)]
pub extern "C" fn identity_u64_fallback(
  _pointer: *mut c_void,
  value: u64,
  _callback: Option<unsafe extern "C" fn()>,
) -> u64 {
  value
}

#[unsafe(no_mangle)]
pub extern "C" fn identity_char(value: c_char) -> c_char {
  value
}

#[unsafe(no_mangle)]
pub extern "C" fn char_is_signed() -> i32 {
  if (c_char::MIN as i32) < 0 { 1 } else { 0 }
}

#[unsafe(no_mangle)]
pub extern "C" fn add_f32(a: f32, b: f32) -> f32 {
  a + b
}

#[unsafe(no_mangle)]
pub extern "C" fn multiply_f32(a: f32, b: f32) -> f32 {
  a * b
}

#[unsafe(no_mangle)]
pub extern "C" fn add_f64(a: f64, b: f64) -> f64 {
  a + b
}

#[unsafe(no_mangle)]
pub extern "C" fn multiply_f64(a: f64, b: f64) -> f64 {
  a * b
}

#[unsafe(no_mangle)]
pub extern "C" fn identity_pointer(ptr: *mut c_void) -> *mut c_void {
  ptr
}

#[unsafe(no_mangle)]
pub extern "C" fn is_null_pointer(ptr: *mut c_void) -> u8 {
  ptr.is_null() as u8
}

#[unsafe(no_mangle)]
pub extern "C" fn pointer_to_usize(ptr: *mut c_void) -> u64 {
  ptr as usize as u64
}

#[unsafe(no_mangle)]
pub extern "C" fn usize_to_pointer(addr: u64) -> *mut c_void {
  addr as usize as *mut c_void
}

#[unsafe(no_mangle)]
pub extern "C" fn string_length(str: *const c_char) -> u64 {
  if str.is_null() {
    0
  } else {
    unsafe { CStr::from_ptr(str) }.to_bytes().len() as u64
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn string_first_char(str: *const c_char) -> u8 {
  if str.is_null() {
    0
  } else {
    unsafe { *str.cast::<u8>() }
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn string_equals_hello(str: *const c_char) -> u8 {
  if str.is_null() {
    0
  } else {
    (unsafe { CStr::from_ptr(str) }.to_bytes() == b"hello") as u8
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn overwrite_string(str: *mut c_char, value: i32, length: u64) -> u8 {
  if str.is_null() {
    return 0;
  }

  unsafe {
    ptr::write_bytes(str.cast::<u8>(), value as u8, length as usize);
    *str.cast::<u8>()
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn string_concat(a: *const c_char, b: *const c_char) -> *mut c_char {
  if a.is_null() || b.is_null() {
    return ptr::null_mut();
  }

  let a = unsafe { CStr::from_ptr(a) }.to_bytes();
  let b = unsafe { CStr::from_ptr(b) }.to_bytes();
  let result = unsafe { libc::malloc(a.len() + b.len() + 1) }.cast::<u8>();
  if result.is_null() {
    return ptr::null_mut();
  }

  unsafe {
    ptr::copy_nonoverlapping(a.as_ptr(), result, a.len());
    ptr::copy_nonoverlapping(b.as_ptr(), result.add(a.len()), b.len());
    *result.add(a.len() + b.len()) = 0;
  }

  result.cast::<c_char>()
}

#[unsafe(no_mangle)]
pub extern "C" fn string_duplicate(str: *const c_char) -> *mut c_char {
  if str.is_null() {
    return ptr::null_mut();
  }

  let bytes = unsafe { CStr::from_ptr(str) }.to_bytes_with_nul();
  let result = unsafe { libc::malloc(bytes.len()) }.cast::<u8>();
  if result.is_null() {
    return ptr::null_mut();
  }

  unsafe {
    ptr::copy_nonoverlapping(bytes.as_ptr(), result, bytes.len());
  }

  result.cast::<c_char>()
}

#[unsafe(no_mangle)]
pub extern "C" fn free_string(str: *mut c_char) {
  unsafe {
    libc::free(str.cast());
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn first_byte(buffer: *const u8) -> u8 {
  if buffer.is_null() {
    0
  } else {
    unsafe { *buffer }
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn fill_buffer(buffer: *mut u8, length: u64, value: u32) {
  if buffer.is_null() {
    return;
  }

  unsafe {
    ptr::write_bytes(buffer, value as u8, length as usize);
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_buffer(buffer: *const u8, length: u64) -> u64 {
  if buffer.is_null() {
    return 0;
  }

  let mut sum = 0usize;
  for index in 0..length as usize {
    sum = sum.wrapping_add(unsafe { *buffer.add(index) } as usize);
  }
  sum as u64
}

#[unsafe(no_mangle)]
pub extern "C" fn reverse_buffer(buffer: *mut u8, length: u64) {
  if buffer.is_null() || length == 0 {
    return;
  }

  let length = length as usize;
  for index in 0..length / 2 {
    unsafe {
      ptr::swap(buffer.add(index), buffer.add(length - 1 - index));
    }
  }
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Point {
  x: i32,
  y: i32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct Point3D {
  x: f32,
  y: f32,
  z: f32,
}

#[unsafe(no_mangle)]
pub extern "C" fn make_point(x: i32, y: i32) -> Point {
  Point { x, y }
}

#[unsafe(no_mangle)]
pub extern "C" fn point_distance_squared(first: Point, second: Point) -> i32 {
  let dx = first.x.wrapping_sub(second.x);
  let dy = first.y.wrapping_sub(second.y);
  dx.wrapping_mul(dx).wrapping_add(dy.wrapping_mul(dy))
}

#[unsafe(no_mangle)]
pub extern "C" fn make_point3d(x: f32, y: f32, z: f32) -> Point3D {
  Point3D { x, y, z }
}

#[unsafe(no_mangle)]
pub extern "C" fn point3d_magnitude_squared(point: Point3D) -> f32 {
  point.x * point.x + point.y * point.y + point.z * point.z
}

#[unsafe(no_mangle)]
pub extern "C" fn logical_and(a: i32, b: i32) -> i32 {
  (a != 0 && b != 0) as i32
}

#[unsafe(no_mangle)]
pub extern "C" fn logical_or(a: i32, b: i32) -> i32 {
  (a != 0 || b != 0) as i32
}

#[unsafe(no_mangle)]
pub extern "C" fn logical_not(a: i32) -> i32 {
  (a == 0) as i32
}

static GLOBAL_COUNTER: AtomicI32 = AtomicI32::new(0);
static GLOBAL_SCRATCH: AtomicI32 = AtomicI32::new(0);

fn store_scratch(value: i32) {
  GLOBAL_SCRATCH.store(value, Ordering::Relaxed);
}

#[unsafe(no_mangle)]
pub extern "C" fn increment_counter() {
  GLOBAL_COUNTER.fetch_add(1, Ordering::Relaxed);
}

#[unsafe(no_mangle)]
pub extern "C" fn get_counter() -> i32 {
  GLOBAL_COUNTER.load(Ordering::Relaxed)
}

#[unsafe(no_mangle)]
pub extern "C" fn reset_counter() {
  GLOBAL_COUNTER.store(0, Ordering::Relaxed);
}

#[unsafe(no_mangle)]
pub extern "C" fn store_sum_2_i32(a: i32, b: i32) {
  store_scratch(a.wrapping_add(b));
}

#[unsafe(no_mangle)]
pub extern "C" fn store_i32(a: i32) {
  store_scratch(a);
}

#[unsafe(no_mangle)]
pub extern "C" fn store_sum_3_i32(a: i32, b: i32, c: i32) {
  store_scratch(a.wrapping_add(b).wrapping_add(c));
}

#[unsafe(no_mangle)]
pub extern "C" fn store_sum_4_i32(a: i32, b: i32, c: i32, d: i32) {
  store_scratch(a.wrapping_add(b).wrapping_add(c).wrapping_add(d));
}

#[unsafe(no_mangle)]
pub extern "C" fn store_sum_5_i32(a: i32, b: i32, c: i32, d: i32, e: i32) {
  store_scratch(
    a.wrapping_add(b)
      .wrapping_add(c)
      .wrapping_add(d)
      .wrapping_add(e),
  );
}

#[unsafe(no_mangle)]
pub extern "C" fn store_sum_6_i32(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32) {
  store_scratch(
    a.wrapping_add(b)
      .wrapping_add(c)
      .wrapping_add(d)
      .wrapping_add(e)
      .wrapping_add(f),
  );
}

#[unsafe(no_mangle)]
pub extern "C" fn store_sum_8_i32(
  a: i32,
  b: i32,
  c: i32,
  d: i32,
  e: i32,
  f: i32,
  g: i32,
  h: i32,
) {
  store_scratch(
    a.wrapping_add(b)
      .wrapping_add(c)
      .wrapping_add(d)
      .wrapping_add(e)
      .wrapping_add(f)
      .wrapping_add(g)
      .wrapping_add(h),
  );
}

#[unsafe(no_mangle)]
pub extern "C" fn get_scratch() -> i32 {
  GLOBAL_SCRATCH.load(Ordering::Relaxed)
}

type IntCallback = unsafe extern "C" fn(i32) -> i32;
type Int8Callback = unsafe extern "C" fn(i8) -> i8;
type PointerCallback = unsafe extern "C" fn() -> *const c_char;
type VoidCallback = unsafe extern "C" fn();
type StringCallback = unsafe extern "C" fn(*const c_char);
type BinaryIntCallback = unsafe extern "C" fn(i32, i32) -> i32;

#[unsafe(no_mangle)]
pub extern "C" fn call_int_callback(callback: Option<IntCallback>, value: i32) -> i32 {
  match callback {
    Some(callback) => unsafe { callback(value) },
    None => -1,
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn call_int8_callback(callback: Option<Int8Callback>, value: i8) -> i8 {
  match callback {
    Some(callback) => unsafe { callback(value) },
    None => 0,
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn call_pointer_callback_is_null(callback: Option<PointerCallback>) -> i32 {
  match callback {
    Some(callback) => unsafe { callback() }.is_null() as i32,
    None => 1,
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn call_void_callback(callback: Option<VoidCallback>) {
  if let Some(callback) = callback {
    unsafe { callback() };
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn string_survives_callback(
  str: *const c_char,
  callback: Option<VoidCallback>,
) -> i32 {
  if let Some(callback) = callback {
    unsafe { callback() };
  }

  if str.is_null() {
    0
  } else {
    (unsafe { CStr::from_ptr(str) }.to_bytes() == b"outer string") as i32
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn call_string_callback(callback: Option<StringCallback>, str: *const c_char) {
  if let Some(callback) = callback {
    unsafe { callback(str) };
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn call_binary_int_callback(
  callback: Option<BinaryIntCallback>,
  a: i32,
  b: i32,
) -> i32 {
  match callback {
    Some(callback) => unsafe { callback(a, b) },
    None => -1,
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn call_callback_multiple_times(callback: Option<IntCallback>, times: i32) {
  if let Some(callback) = callback {
    for index in 0..times {
      let _ = unsafe { callback(index) };
    }
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn divide_i32(a: i32, b: i32) -> i32 {
  if b == 0 {
    0
  } else {
    a.wrapping_div(b)
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn allocate_memory(size: usize) -> *mut c_void {
  unsafe { libc::malloc(size) }
}

#[unsafe(no_mangle)]
pub extern "C" fn deallocate_memory(ptr: *mut c_void) {
  unsafe {
    libc::free(ptr);
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn safe_strlen(str: *const c_char) -> i32 {
  if str.is_null() {
    -1
  } else {
    unsafe { CStr::from_ptr(str) }.to_bytes().len() as i32
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_five_i32(a: i32, b: i32, c: i32, d: i32, e: i32) -> i32 {
  a.wrapping_add(b)
    .wrapping_add(c)
    .wrapping_add(d)
    .wrapping_add(e)
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_5_i32(a: i32, b: i32, c: i32, d: i32, e: i32) -> i32 {
  sum_five_i32(a, b, c, d, e)
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_five_f64(a: f64, b: f64, c: f64, d: f64, e: f64) -> f64 {
  a + b + c + d + e
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_3_i32(a: i32, b: i32, c: i32) -> i32 {
  a.wrapping_add(b).wrapping_add(c)
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_4_i32(a: i32, b: i32, c: i32, d: i32) -> i32 {
  a.wrapping_add(b).wrapping_add(c).wrapping_add(d)
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_6_i32(a: i32, b: i32, c: i32, d: i32, e: i32, f: i32) -> i32 {
  a.wrapping_add(b)
    .wrapping_add(c)
    .wrapping_add(d)
    .wrapping_add(e)
    .wrapping_add(f)
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_8_i32(
  a: i32,
  b: i32,
  c: i32,
  d: i32,
  e: i32,
  f: i32,
  g: i32,
  h: i32,
) -> i32 {
  a.wrapping_add(b)
    .wrapping_add(c)
    .wrapping_add(d)
    .wrapping_add(e)
    .wrapping_add(f)
    .wrapping_add(g)
    .wrapping_add(h)
}

#[unsafe(no_mangle)]
pub extern "C" fn sum_7_i32(
  a: i32,
  b: i32,
  c: i32,
  d: i32,
  e: i32,
  f: i32,
  g: i32,
) -> i32 {
  a.wrapping_add(b)
    .wrapping_add(c)
    .wrapping_add(d)
    .wrapping_add(e)
    .wrapping_add(f)
    .wrapping_add(g)
}

#[unsafe(no_mangle)]
pub extern "C" fn mixed_operation(i: i32, f: f32, d: f64, u: u32) -> f64 {
  i as f64 + f as f64 + d + u as f64
}

#[unsafe(no_mangle)]
pub static CONSTANT_I32: i32 = 42;

#[unsafe(no_mangle)]
pub static CONSTANT_U64: u64 = 0xDEAD_BEEF_CAFE_BABE;

#[unsafe(no_mangle)]
pub static CONSTANT_F32: f32 = 3.14159;

#[unsafe(no_mangle)]
pub static CONSTANT_F64: f64 = 2.718281828459045;

#[doc(hidden)]
#[repr(transparent)]
pub struct StaticPointer(*const c_char);

unsafe impl Sync for StaticPointer {}

#[unsafe(no_mangle)]
pub static CONSTANT_STRING: StaticPointer =
  StaticPointer(b"Hello from FFI addon\0".as_ptr().cast::<c_char>());

#[unsafe(no_mangle)]
pub extern "C" fn array_get_i32(arr: *const i32, index: usize) -> i32 {
  if arr.is_null() {
    0
  } else {
    unsafe { *arr.add(index) }
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn array_set_i32(arr: *mut i32, index: usize, value: i32) {
  if !arr.is_null() {
    unsafe {
      *arr.add(index) = value;
    }
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn array_get_f64(arr: *const f64, index: usize) -> f64 {
  if arr.is_null() {
    0.0
  } else {
    unsafe { *arr.add(index) }
  }
}

#[unsafe(no_mangle)]
pub extern "C" fn array_set_f64(arr: *mut f64, index: usize, value: f64) {
  if !arr.is_null() {
    unsafe {
      *arr.add(index) = value;
    }
  }
}

#[cfg(not(target_os = "windows"))]
#[unsafe(no_mangle)]
pub extern "C" fn readonly_memory() -> *mut c_void {
  unsafe {
    libc::mmap(
      ptr::null_mut(),
      4096,
      libc::PROT_READ,
      libc::MAP_PRIVATE | libc::MAP_ANON,
      -1,
      0,
    )
  }
}
