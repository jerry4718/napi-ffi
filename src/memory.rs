use std::ffi::{c_char, CStr};

use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::low;
use crate::types::{failure, to_u64};

#[napi]
pub fn read_int8(pointer: BigInt) -> Result<i8> {
  let address = to_u64(&pointer)? as usize;
  Ok(unsafe { std::ptr::read_unaligned(address as *const i8) })
}

#[napi]
pub fn read_uint8(pointer: BigInt) -> Result<u8> {
  let address = to_u64(&pointer)? as usize;
  Ok(unsafe { std::ptr::read_unaligned(address as *const u8) })
}

#[napi]
pub fn read_int16(pointer: BigInt) -> Result<i16> {
  let address = to_u64(&pointer)? as usize;
  Ok(unsafe { std::ptr::read_unaligned(address as *const i16) })
}

#[napi]
pub fn read_uint16(pointer: BigInt) -> Result<u16> {
  let address = to_u64(&pointer)? as usize;
  Ok(unsafe { std::ptr::read_unaligned(address as *const u16) })
}

#[napi]
pub fn read_int32(pointer: BigInt) -> Result<i32> {
  let address = to_u64(&pointer)? as usize;
  Ok(unsafe { std::ptr::read_unaligned(address as *const i32) })
}

#[napi]
pub fn read_uint32(pointer: BigInt) -> Result<u32> {
  let address = to_u64(&pointer)? as usize;
  Ok(unsafe { std::ptr::read_unaligned(address as *const u32) })
}

#[napi]
pub fn read_int64(pointer: BigInt) -> Result<BigInt> {
  let address = to_u64(&pointer)? as usize;
  Ok(BigInt::from(unsafe {
    std::ptr::read_unaligned(address as *const i64)
  }))
}

#[napi]
pub fn read_uint64(pointer: BigInt) -> Result<BigInt> {
  let address = to_u64(&pointer)? as usize;
  Ok(BigInt::from(unsafe {
    std::ptr::read_unaligned(address as *const u64)
  }))
}

#[napi]
pub fn read_float32(pointer: BigInt) -> Result<f64> {
  let address = to_u64(&pointer)? as usize;
  Ok(unsafe { std::ptr::read_unaligned(address as *const f32) } as f64)
}

#[napi]
pub fn read_float64(pointer: BigInt) -> Result<f64> {
  let address = to_u64(&pointer)? as usize;
  Ok(unsafe { std::ptr::read_unaligned(address as *const f64) })
}

#[napi]
pub fn write_int8(pointer: BigInt, value: i8) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  unsafe { std::ptr::write_unaligned(address as *mut i8, value) };
  Ok(())
}

#[napi]
pub fn write_uint8(pointer: BigInt, value: u8) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  unsafe { std::ptr::write_unaligned(address as *mut u8, value) };
  Ok(())
}

#[napi]
pub fn write_int16(pointer: BigInt, value: i16) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  unsafe { std::ptr::write_unaligned(address as *mut i16, value) };
  Ok(())
}

#[napi]
pub fn write_uint16(pointer: BigInt, value: u16) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  unsafe { std::ptr::write_unaligned(address as *mut u16, value) };
  Ok(())
}

#[napi]
pub fn write_int32(pointer: BigInt, value: i32) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  unsafe { std::ptr::write_unaligned(address as *mut i32, value) };
  Ok(())
}

#[napi]
pub fn write_uint32(pointer: BigInt, value: u32) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  unsafe { std::ptr::write_unaligned(address as *mut u32, value) };
  Ok(())
}

#[napi]
pub fn write_int64(pointer: BigInt, value: BigInt) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  let (raw, lossless) = value.get_i64();
  if !lossless {
    return Err(failure("Value must be an int64"));
  }
  unsafe { std::ptr::write_unaligned(address as *mut i64, raw) };
  Ok(())
}

#[napi]
pub fn write_uint64(pointer: BigInt, value: BigInt) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  let (signed, raw, lossless) = value.get_u64();
  if signed || !lossless {
    return Err(failure("Value must be a uint64"));
  }
  unsafe { std::ptr::write_unaligned(address as *mut u64, raw) };
  Ok(())
}

#[napi]
pub fn write_float32(pointer: BigInt, value: f64) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  unsafe { std::ptr::write_unaligned(address as *mut f32, value as f32) };
  Ok(())
}

#[napi]
pub fn write_float64(pointer: BigInt, value: f64) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  unsafe { std::ptr::write_unaligned(address as *mut f64, value) };
  Ok(())
}

#[napi]
pub fn raw_address_of_buffer(buffer: Buffer) -> Result<u64> {
  Ok(buffer.as_ptr() as usize as u64)
}

#[napi]
pub fn read_bytes(pointer: BigInt, length: u32) -> Result<Buffer> {
  let address = to_u64(&pointer)? as usize;
  let length = length as usize;
  if length == 0 {
    return Ok(Vec::new().into());
  }
  if address == 0 {
    return Err(failure("Cannot dereference a null pointer"));
  }
  let bytes = unsafe { std::slice::from_raw_parts(address as *const u8, length) }.to_vec();
  Ok(bytes.into())
}

#[napi]
pub fn write_bytes(pointer: BigInt, data: Buffer) -> Result<()> {
  let address = to_u64(&pointer)? as usize;
  if data.is_empty() {
    return Ok(());
  }
  if address == 0 {
    return Err(failure("Cannot dereference a null pointer"));
  }
  unsafe {
    std::ptr::copy_nonoverlapping(data.as_ptr(), address as *mut u8, data.len());
  }
  Ok(())
}

#[napi]
pub fn read_c_string(pointer: BigInt) -> Result<Option<String>> {
  let address = to_u64(&pointer)? as usize;
  if address == 0 {
    return Ok(None);
  }
  let value = unsafe { CStr::from_ptr(address as *const c_char) };
  Ok(Some(value.to_string_lossy().into_owned()))
}

#[napi]
pub fn buffer_from_pointer(env: Env, pointer: BigInt, length: u32, copy: bool) -> Result<Buffer> {
  let address = to_u64(&pointer)? as usize;
  let length = length as usize;
  if length == 0 {
    return Ok(Vec::new().into());
  }
  if address == 0 {
    return Err(failure("Cannot create a buffer from a null pointer"));
  }
  if copy {
    let bytes = unsafe { std::slice::from_raw_parts(address as *const u8, length) }.to_vec();
    return Ok(bytes.into());
  }
  let slice =
    unsafe { BufferSlice::from_external(&env, address as *mut u8, length, (), |_env, _hint| {}) }?;
  slice.into_buffer(&env)
}

#[napi]
pub fn array_buffer_from_pointer<'env>(
  env: Env,
  pointer: BigInt,
  length: u32,
  copy: bool,
) -> Result<ArrayBuffer<'env>> {
  let address = to_u64(&pointer)? as usize;
  let length = length as usize;
  if length == 0 {
    return ArrayBuffer::from_data(&env, Vec::<u8>::new());
  }
  if address == 0 {
    return Err(failure("Cannot create an ArrayBuffer from a null pointer"));
  }
  if copy {
    let bytes = unsafe { std::slice::from_raw_parts(address as *const u8, length) }.to_vec();
    return ArrayBuffer::from_data(&env, bytes);
  }
  let buffer = unsafe {
    ArrayBuffer::from_external(&env, address as *mut u8, length, (), |_env: Env, _hint: ()| {})
  }?;
  Ok(buffer)
}

#[napi]
pub fn event_loop_address(env: Env) -> Result<u64> {
  low::event_loop_address(&env)
}

#[napi]
pub fn char_is_signed() -> bool {
  (c_char::MAX as i64) <= 127
}

#[napi]
pub fn pointer_max() -> u64 {
  usize::MAX as u64
}
