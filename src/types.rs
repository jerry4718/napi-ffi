use std::ffi::CString;
use std::mem::{align_of, size_of};
use std::os::raw::c_void;
use std::ptr;
use std::sync::{Mutex, MutexGuard};

use libffi::middle::{Cif, Type};
use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::low;

const MAX_SAFE: f64 = 9007199254740991.0;

#[derive(Clone, Copy, PartialEq, Eq)]
#[napi(string_enum = "lowercase")]
pub enum FfiKind {
  Void,
  Int8,
  Uint8,
  Int16,
  Uint16,
  Int32,
  Uint32,
  Int64,
  Uint64,
  Float32,
  Float64,
  Pointer,
}

pub(crate) fn failure(message: impl Into<String>) -> Error {
  Error::new(Status::GenericFailure, message.into())
}

pub(crate) fn to_u64(value: &BigInt) -> Result<u64> {
  let (signed, raw, lossless) = value.get_u64();
  if signed || !lossless {
    return Err(Error::new(
      Status::InvalidArg,
      "Value must be a non-negative uint64",
    ));
  }
  Ok(raw)
}

pub(crate) fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
  mutex
    .lock()
    .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedVoid;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedInt8;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedUint8;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedInt16;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedUint16;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedInt32;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedUint32;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedInt64;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedUint64;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedFloat32;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedFloat64;
#[derive(Clone, Copy, Debug)]
pub(crate) struct TypedPointer;

pub(crate) enum ConvertContext<'a> {
  Argument {
    index: usize,
    strings: &'a mut Vec<CString>,
  },
  CallbackReturn,
}

impl ConvertContext<'_> {
  fn is_argument(&self) -> bool {
    matches!(self, Self::Argument { .. })
  }

  fn fail(&self, suffix: &str) -> ConversionError {
    match self {
      Self::Argument { index, .. } => ConversionError::Argument {
        message: format!("Argument {index} {suffix}"),
      },
      Self::CallbackReturn => ConversionError::CallbackReturn,
    }
  }

  fn push_string(&mut self, string: CString) {
    if let Self::Argument { strings, .. } = self {
      strings.push(string);
    }
  }
}

pub(crate) enum ConversionError {
  Argument { message: String },
  Napi(Error),
  CallbackReturn,
}

impl ConversionError {
  pub(crate) fn into_napi(self) -> Error {
    match self {
      Self::Argument { message } => Error::new(Status::InvalidArg, message),
      Self::Napi(error) => error,
      Self::CallbackReturn => Error::new(
        Status::InvalidArg,
        "Callback returned invalid value for declared FFI type",
      ),
    }
  }
}

pub(crate) trait TypedType: Send + Sync {
  fn size(&self) -> usize;
  fn align(&self) -> usize;
  fn ffi_type(&self) -> Type;
  fn is_void(&self) -> bool {
    false
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>>;

  unsafe fn write_js(
    &self,
    env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError>;

  unsafe fn read_number(&self, _pointer: *const c_void) -> Option<f64> {
    None
  }

  unsafe fn read_bigint(&self, _pointer: *const c_void) -> Option<BigInt> {
    None
  }
}

unsafe fn read_abi_value<T: Copy>(pointer: *const c_void) -> T {
  unsafe { ptr::read_unaligned(pointer.cast::<T>()) }
}

unsafe fn write_abi_value<T>(pointer: *mut c_void, value: T) {
  unsafe { ptr::write_unaligned(pointer.cast::<T>(), value) }
}

fn number_value(
  value: &Unknown,
  context: &ConvertContext<'_>,
  message: &str,
) -> std::result::Result<f64, ConversionError> {
  let value_type = value.get_type().map_err(|_| context.fail(message))?;
  if value_type != ValueType::Number {
    return Err(context.fail(message));
  }
  unsafe { value.cast::<f64>() }.map_err(|_| context.fail(message))
}

fn integer_number(
  value: &Unknown,
  context: &ConvertContext<'_>,
  message: &str,
  min: f64,
  max: f64,
) -> std::result::Result<f64, ConversionError> {
  let number = number_value(value, context, message)?;
  if !number.is_finite() || number.floor() != number || number < min || number > max {
    return Err(context.fail(message));
  }
  Ok(number)
}

fn int64_value(
  value: &Unknown,
  context: &ConvertContext<'_>,
) -> std::result::Result<i64, ConversionError> {
  let value_type = value
    .get_type()
    .map_err(|_| context.fail("must be an int64"))?;
  match value_type {
    ValueType::BigInt => {
      let bigint =
        unsafe { value.cast::<BigInt>() }.map_err(|_| context.fail("must be an int64"))?;
      let (number, lossless) = bigint.get_i64();
      if lossless {
        Ok(number)
      } else {
        Err(context.fail("must be an int64"))
      }
    }
    ValueType::Number if context.is_argument() => {
      let number = number_value(value, context, "must be an int64")?;
      if !number.is_finite() || number.floor() != number || number < -MAX_SAFE || number > MAX_SAFE
      {
        return Err(context.fail("must be an int64"));
      }
      Ok(number as i64)
    }
    _ => Err(context.fail("must be an int64")),
  }
}

fn uint64_value(
  value: &Unknown,
  context: &ConvertContext<'_>,
) -> std::result::Result<u64, ConversionError> {
  let value_type = value
    .get_type()
    .map_err(|_| context.fail("must be a uint64"))?;
  match value_type {
    ValueType::BigInt => {
      let bigint =
        unsafe { value.cast::<BigInt>() }.map_err(|_| context.fail("must be a uint64"))?;
      let (signed, number, lossless) = bigint.get_u64();
      if !signed && lossless {
        Ok(number)
      } else {
        Err(context.fail("must be a uint64"))
      }
    }
    ValueType::Number if context.is_argument() => {
      let number = number_value(value, context, "must be a uint64")?;
      if !number.is_finite() || number.floor() != number || number < 0.0 || number > MAX_SAFE {
        return Err(context.fail("must be a uint64"));
      }
      Ok(number as u64)
    }
    _ => Err(context.fail("must be a uint64")),
  }
}

fn pointer_address(
  env: &Env,
  value: &Unknown,
  context: &mut ConvertContext<'_>,
) -> std::result::Result<usize, ConversionError> {
  let value_type = value
    .get_type()
    .map_err(|_| context.fail("must be a buffer, an ArrayBuffer, a string, or a bigint"))?;
  match value_type {
    ValueType::Undefined | ValueType::Null => Ok(0),
    ValueType::BigInt => {
      let bigint = unsafe { value.cast::<BigInt>() }
        .map_err(|_| context.fail("must be a non-negative pointer bigint"))?;
      let (signed, raw, lossless) = bigint.get_u64();
      if signed || !lossless || raw > usize::MAX as u64 {
        Err(context.fail("must be a non-negative pointer bigint"))
      } else {
        Ok(raw as usize)
      }
    }
    ValueType::String if context.is_argument() => {
      let text = unsafe { value.cast::<String>() }
        .map_err(|_| context.fail("must be a buffer, an ArrayBuffer, a string, or a bigint"))?;
      if text.contains('\0') {
        return Err(context.fail("must not contain null bytes"));
      }
      let string = CString::new(text).map_err(|_| context.fail("must not contain null bytes"))?;
      let address = string.as_ptr() as usize;
      context.push_string(string);
      Ok(address)
    }
    ValueType::Object if context.is_argument() => match low::inspect_pointer_object(env, *value) {
      Ok(Some(object)) => {
        if object.detached {
          if object.is_array_buffer {
            Err(context.fail("is a detached ArrayBuffer"))
          } else {
            Err(context.fail("is an ArrayBufferView backed by a detached ArrayBuffer"))
          }
        } else {
          Ok(object.address)
        }
      }
      Ok(None) => Err(context.fail("must be a buffer, an ArrayBuffer, a string, or a bigint")),
      Err(error) => Err(ConversionError::Napi(error)),
    },
    _ => Err(context.fail("must be a buffer, an ArrayBuffer, a string, or a bigint")),
  }
}

impl TypedType for TypedVoid {
  fn size(&self) -> usize {
    0
  }

  fn align(&self) -> usize {
    1
  }

  fn ffi_type(&self) -> Type {
    Type::void()
  }

  fn is_void(&self) -> bool {
    true
  }

  unsafe fn read_js(&self, env: &Env, _pointer: *const c_void) -> Result<Unknown<'static>> {
    low::to_unknown(env, ())
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    _value: &Unknown,
    context: &mut ConvertContext<'_>,
    _pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    match context {
      ConvertContext::Argument { .. } => Err(ConversionError::Argument {
        message: "Argument type must not be 'void'".to_owned(),
      }),
      ConvertContext::CallbackReturn => Ok(()),
    }
  }
}

impl TypedType for TypedInt8 {
  fn size(&self) -> usize {
    size_of::<i8>()
  }

  fn align(&self) -> usize {
    align_of::<i8>()
  }

  fn ffi_type(&self) -> Type {
    Type::i8()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<i8>(pointer) };
    low::to_unknown(env, value as f64)
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let number = integer_number(value, context, "must be an int8", -128.0, 127.0)?;
    unsafe { write_abi_value(pointer, number as i8) };
    Ok(())
  }

  unsafe fn read_number(&self, pointer: *const c_void) -> Option<f64> {
    unsafe { Some(read_abi_value::<i8>(pointer) as f64) }
  }
}

impl TypedType for TypedUint8 {
  fn size(&self) -> usize {
    size_of::<u8>()
  }

  fn align(&self) -> usize {
    align_of::<u8>()
  }

  fn ffi_type(&self) -> Type {
    Type::u8()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<u8>(pointer) };
    low::to_unknown(env, value as f64)
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let number = integer_number(value, context, "must be a uint8", 0.0, 255.0)?;
    unsafe { write_abi_value(pointer, number as u8) };
    Ok(())
  }

  unsafe fn read_number(&self, pointer: *const c_void) -> Option<f64> {
    unsafe { Some(read_abi_value::<u8>(pointer) as f64) }
  }
}

impl TypedType for TypedInt16 {
  fn size(&self) -> usize {
    size_of::<i16>()
  }

  fn align(&self) -> usize {
    align_of::<i16>()
  }

  fn ffi_type(&self) -> Type {
    Type::i16()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<i16>(pointer) };
    low::to_unknown(env, value as f64)
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let number = integer_number(value, context, "must be an int16", -32768.0, 32767.0)?;
    unsafe { write_abi_value(pointer, number as i16) };
    Ok(())
  }

  unsafe fn read_number(&self, pointer: *const c_void) -> Option<f64> {
    unsafe { Some(read_abi_value::<i16>(pointer) as f64) }
  }
}

impl TypedType for TypedUint16 {
  fn size(&self) -> usize {
    size_of::<u16>()
  }

  fn align(&self) -> usize {
    align_of::<u16>()
  }

  fn ffi_type(&self) -> Type {
    Type::u16()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<u16>(pointer) };
    low::to_unknown(env, value as f64)
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let number = integer_number(value, context, "must be a uint16", 0.0, 65535.0)?;
    unsafe { write_abi_value(pointer, number as u16) };
    Ok(())
  }

  unsafe fn read_number(&self, pointer: *const c_void) -> Option<f64> {
    unsafe { Some(read_abi_value::<u16>(pointer) as f64) }
  }
}

impl TypedType for TypedInt32 {
  fn size(&self) -> usize {
    size_of::<i32>()
  }

  fn align(&self) -> usize {
    align_of::<i32>()
  }

  fn ffi_type(&self) -> Type {
    Type::i32()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<i32>(pointer) };
    low::to_unknown(env, value as f64)
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let number = integer_number(
      value,
      context,
      "must be an int32",
      -2147483648.0,
      2147483647.0,
    )?;
    unsafe { write_abi_value(pointer, number as i32) };
    Ok(())
  }

  unsafe fn read_number(&self, pointer: *const c_void) -> Option<f64> {
    unsafe { Some(read_abi_value::<i32>(pointer) as f64) }
  }
}

impl TypedType for TypedUint32 {
  fn size(&self) -> usize {
    size_of::<u32>()
  }

  fn align(&self) -> usize {
    align_of::<u32>()
  }

  fn ffi_type(&self) -> Type {
    Type::u32()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<u32>(pointer) };
    low::to_unknown(env, value as f64)
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let number = integer_number(value, context, "must be a uint32", 0.0, 4294967295.0)?;
    unsafe { write_abi_value(pointer, number as u32) };
    Ok(())
  }

  unsafe fn read_number(&self, pointer: *const c_void) -> Option<f64> {
    unsafe { Some(read_abi_value::<u32>(pointer) as f64) }
  }
}

impl TypedType for TypedInt64 {
  fn size(&self) -> usize {
    size_of::<i64>()
  }

  fn align(&self) -> usize {
    align_of::<i64>()
  }

  fn ffi_type(&self) -> Type {
    Type::i64()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<i64>(pointer) };
    low::to_unknown(env, BigInt::from(value))
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let value = int64_value(value, context)?;
    unsafe { write_abi_value(pointer, value) };
    Ok(())
  }

  unsafe fn read_bigint(&self, pointer: *const c_void) -> Option<BigInt> {
    unsafe { Some(BigInt::from(read_abi_value::<i64>(pointer))) }
  }
}

impl TypedType for TypedUint64 {
  fn size(&self) -> usize {
    size_of::<u64>()
  }

  fn align(&self) -> usize {
    align_of::<u64>()
  }

  fn ffi_type(&self) -> Type {
    Type::u64()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<u64>(pointer) };
    low::to_unknown(env, BigInt::from(value))
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let value = uint64_value(value, context)?;
    unsafe { write_abi_value(pointer, value) };
    Ok(())
  }

  unsafe fn read_bigint(&self, pointer: *const c_void) -> Option<BigInt> {
    unsafe { Some(BigInt::from(read_abi_value::<u64>(pointer))) }
  }
}

impl TypedType for TypedFloat32 {
  fn size(&self) -> usize {
    size_of::<f32>()
  }

  fn align(&self) -> usize {
    align_of::<f32>()
  }

  fn ffi_type(&self) -> Type {
    Type::f32()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<f32>(pointer) };
    low::to_unknown(env, value as f64)
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let number = number_value(value, context, "must be a float")?;
    unsafe { write_abi_value(pointer, number as f32) };
    Ok(())
  }

  unsafe fn read_number(&self, pointer: *const c_void) -> Option<f64> {
    unsafe { Some(read_abi_value::<f32>(pointer) as f64) }
  }
}

impl TypedType for TypedFloat64 {
  fn size(&self) -> usize {
    size_of::<f64>()
  }

  fn align(&self) -> usize {
    align_of::<f64>()
  }

  fn ffi_type(&self) -> Type {
    Type::f64()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<f64>(pointer) };
    low::to_unknown(env, value)
  }

  unsafe fn write_js(
    &self,
    _env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let number = number_value(value, context, "must be a double")?;
    unsafe { write_abi_value(pointer, number) };
    Ok(())
  }

  unsafe fn read_number(&self, pointer: *const c_void) -> Option<f64> {
    unsafe { Some(read_abi_value::<f64>(pointer)) }
  }
}

impl TypedType for TypedPointer {
  fn size(&self) -> usize {
    size_of::<usize>()
  }

  fn align(&self) -> usize {
    align_of::<usize>()
  }

  fn ffi_type(&self) -> Type {
    Type::pointer()
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<usize>(pointer) };
    low::to_unknown(env, BigInt::from(value as u64))
  }

  unsafe fn write_js(
    &self,
    env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    let address = pointer_address(env, value, context)?;
    unsafe { write_abi_value(pointer, address) };
    Ok(())
  }

  unsafe fn read_bigint(&self, pointer: *const c_void) -> Option<BigInt> {
    unsafe { Some(BigInt::from(read_abi_value::<usize>(pointer) as u64)) }
  }
}

static TYPED_VOID: TypedVoid = TypedVoid;
static TYPED_INT8: TypedInt8 = TypedInt8;
static TYPED_UINT8: TypedUint8 = TypedUint8;
static TYPED_INT16: TypedInt16 = TypedInt16;
static TYPED_UINT16: TypedUint16 = TypedUint16;
static TYPED_INT32: TypedInt32 = TypedInt32;
static TYPED_UINT32: TypedUint32 = TypedUint32;
static TYPED_INT64: TypedInt64 = TypedInt64;
static TYPED_UINT64: TypedUint64 = TypedUint64;
static TYPED_FLOAT32: TypedFloat32 = TypedFloat32;
static TYPED_FLOAT64: TypedFloat64 = TypedFloat64;
static TYPED_POINTER: TypedPointer = TypedPointer;

pub(crate) type TypedKind = &'static dyn TypedType;

fn from_ffi_kind(kind: FfiKind) -> TypedKind {
  match kind {
    FfiKind::Void => &TYPED_VOID,
    FfiKind::Int8 => &TYPED_INT8,
    FfiKind::Uint8 => &TYPED_UINT8,
    FfiKind::Int16 => &TYPED_INT16,
    FfiKind::Uint16 => &TYPED_UINT16,
    FfiKind::Int32 => &TYPED_INT32,
    FfiKind::Uint32 => &TYPED_UINT32,
    FfiKind::Int64 => &TYPED_INT64,
    FfiKind::Uint64 => &TYPED_UINT64,
    FfiKind::Float32 => &TYPED_FLOAT32,
    FfiKind::Float64 => &TYPED_FLOAT64,
    FfiKind::Pointer => &TYPED_POINTER,
  }
}

pub(crate) struct ArgumentLayout {
  pub(crate) slots: Vec<usize>,
  pub(crate) byte_len: usize,
}

#[derive(Clone)]
pub(crate) struct TypedSignature {
  pub(crate) arguments: Vec<TypedKind>,
  pub(crate) return_type: TypedKind,
}

impl TypedSignature {
  pub(crate) fn new(argument_kinds: Vec<FfiKind>, return_kind: FfiKind) -> Self {
    Self {
      arguments: argument_kinds.into_iter().map(from_ffi_kind).collect(),
      return_type: from_ffi_kind(return_kind),
    }
  }

  pub(crate) fn build_cif(&self) -> Result<Cif> {
    let arguments = self
      .arguments
      .iter()
      .map(|kind| kind.ffi_type())
      .collect::<Vec<_>>();
    Cif::try_new(arguments, self.return_type.ffi_type()).map_err(|_| failure("ffi_prep_cif failed"))
  }

  pub(crate) fn argument_layout(&self) -> ArgumentLayout {
    let mut offset = 0usize;
    let mut slots = Vec::with_capacity(self.arguments.len());
    for kind in &self.arguments {
      offset = offset.next_multiple_of(kind.align());
      slots.push(offset);
      offset += kind.size();
    }
    ArgumentLayout {
      slots,
      byte_len: offset,
    }
  }
}
