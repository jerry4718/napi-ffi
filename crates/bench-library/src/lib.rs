use std::cell::RefCell;
use std::ffi::{c_char, CStr};

thread_local! {
  static CONCATENATED: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

#[unsafe(no_mangle)]
pub extern "C" fn add_i32(a: i32, b: i32) -> i32 {
  a.wrapping_add(b)
}

#[unsafe(no_mangle)]
pub extern "C" fn call_int_callback(
  callback: Option<unsafe extern "C" fn(i32) -> i32>,
  value: i32,
) -> i32 {
  match callback {
    Some(callback) => unsafe { callback(value) },
    None => 0,
  }
}

#[unsafe(export_name = "concatenateStrings")]
pub extern "C" fn concatenate_strings(a: *const c_char, b: *const c_char) -> *const c_char {
  let a = unsafe { CStr::from_ptr(a) }.to_bytes();
  let b = unsafe { CStr::from_ptr(b) }.to_bytes();

  CONCATENATED.with(|result| {
    let mut result = result.borrow_mut();
    result.clear();
    result.reserve(a.len() + b.len() + 1);
    result.extend_from_slice(a);
    result.extend_from_slice(b);
    result.push(0);
    result.as_ptr().cast::<c_char>()
  })
}
