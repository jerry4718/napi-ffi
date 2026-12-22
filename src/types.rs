use std::ffi::CString;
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

trait TypedRange {
  const MIN: f64;
  const MAX: f64;
}

macro_rules! typed_range {
  ($($ident:ty),+) => {
    $(
      impl TypedRange for $ident {
        const MAX: f64 = Self::MAX as f64;
        const MIN: f64 = Self::MIN as f64;
      }
    )+
  };
}

typed_range!(i8, u8, i16, u16, i32, u32);

pub(crate) trait TypedTypeInfo: Send + Sync {
  fn size(&self) -> usize;
  fn align(&self) -> usize;
  fn ffi_type(&self) -> Type;
  fn is_void(&self) -> bool {
    false
  }
}

pub(crate) trait TypedReadJs: Send + Sync {
  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>>;
}

pub(crate) trait TypedWriteJs: Send + Sync {
  unsafe fn write_js(
    &self,
    env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError>;
}

pub(crate) trait TypedType: Send + Sync {
  fn size(&self) -> usize;
  fn align(&self) -> usize;
  fn ffi_type(&self) -> Type;
  fn is_void(&self) -> bool;

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>>;

  unsafe fn write_js(
    &self,
    env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError>;
}

impl<T> TypedType for T
where
  T: TypedTypeInfo + TypedReadJs + TypedWriteJs,
{
  fn size(&self) -> usize {
    TypedTypeInfo::size(self)
  }

  fn align(&self) -> usize {
    TypedTypeInfo::align(self)
  }

  fn ffi_type(&self) -> Type {
    TypedTypeInfo::ffi_type(self)
  }

  fn is_void(&self) -> bool {
    TypedTypeInfo::is_void(self)
  }

  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    unsafe { TypedReadJs::read_js(self, env, pointer) }
  }

  unsafe fn write_js(
    &self,
    env: &Env,
    value: &Unknown,
    context: &mut ConvertContext<'_>,
    pointer: *mut c_void,
  ) -> std::result::Result<(), ConversionError> {
    unsafe { TypedWriteJs::write_js(self, env, value, context, pointer) }
  }
}

unsafe fn read_abi_value<T: Copy>(pointer: *const c_void) -> T {
  unsafe { ptr::read_unaligned(pointer.cast::<T>()) }
}

unsafe fn write_abi_value<T>(pointer: *mut c_void, value: T) {
  unsafe { ptr::write_unaligned(pointer.cast::<T>(), value) }
}

macro_rules! impl_typed_type_info {
  ($($tag:ident, $ty:ty, $ffi:expr $(, is_void: $is_void: expr)?);+ $(;)?) => {
    $(
      impl TypedTypeInfo for $tag {
        fn size(&self) -> usize {
          size_of::<$ty>()
        }

        fn align(&self) -> usize {
          align_of::<$ty>()
        }

        fn ffi_type(&self) -> Type {
          $ffi
        }

        $(fn is_void(&self) -> bool {
          $is_void
        })?
      }
    )+
  };
}

impl_typed_type_info!(
  TypedInt8, i8, Type::i8();
  TypedUint8, u8, Type::u8();
  TypedInt16, i16, Type::i16();
  TypedUint16, u16, Type::u16();
  TypedInt32, i32, Type::i32();
  TypedUint32, u32, Type::u32();
  TypedInt64, i64, Type::i64();
  TypedUint64, u64, Type::u64();
  TypedFloat32, f32, Type::f32();
  TypedFloat64, f64, Type::f64();
  TypedPointer, usize, Type::pointer();
  TypedVoid, (), Type::void(), is_void: true;
);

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

fn integer_number<T>(
  value: &Unknown,
  context: &ConvertContext<'_>,
  message: &str,
) -> std::result::Result<f64, ConversionError>
where
  T: TypedRange,
{
  let number = number_value(value, context, message)?;
  if !number.is_finite() || number.floor() != number || number < T::MIN || number > T::MAX {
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

macro_rules! impl_integer_typed {
  ($($tag:ident, $ty:ident, $must:literal);+ $(;)?) => {
    $(
      impl TypedWriteJs for $tag {
        unsafe fn write_js(
          &self,
          _env: &Env,
          value: &Unknown,
          context: &mut ConvertContext<'_>,
          pointer: *mut c_void,
        ) -> std::result::Result<(), ConversionError> {
          let number = integer_number::<$ty>(value, context, $must)?;
          unsafe { write_abi_value(pointer, number as $ty) };
          Ok(())
        }
      }
    )+
  };
}

impl_integer_typed!(
  TypedInt8, i8, "must be an int8";
  TypedUint8, u8, "must be a uint8";
  TypedInt16, i16, "must be an int16";
  TypedUint16, u16, "must be a uint16";
  TypedInt32, i32, "must be an int32";
  TypedUint32, u32, "must be a uint32";
);

macro_rules! impl_bigint_typed {
  ($tag:ident, $ty:ident, $convert:ident) => {
    impl TypedReadJs for $tag {
      unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
        let value = unsafe { read_abi_value::<$ty>(pointer) };
        low::to_unknown(env, BigInt::from(value))
      }
    }

    impl TypedWriteJs for $tag {
      unsafe fn write_js(
        &self,
        _env: &Env,
        value: &Unknown,
        context: &mut ConvertContext<'_>,
        pointer: *mut c_void,
      ) -> std::result::Result<(), ConversionError> {
        let value = $convert(value, context)?;
        unsafe { write_abi_value(pointer, value) };
        Ok(())
      }
    }
  };
}

impl_bigint_typed!(TypedInt64, i64, int64_value);
impl_bigint_typed!(TypedUint64, u64, uint64_value);

macro_rules! impl_float_typed {
  ($tag:ident, $ty:ident, $must:literal) => {
    impl TypedWriteJs for $tag {
      unsafe fn write_js(
        &self,
        _env: &Env,
        value: &Unknown,
        context: &mut ConvertContext<'_>,
        pointer: *mut c_void,
      ) -> std::result::Result<(), ConversionError> {
        let number = number_value(value, context, $must)?;
        unsafe { write_abi_value(pointer, number as $ty) };
        Ok(())
      }
    }
  };
}

impl_float_typed!(TypedFloat32, f32, "must be a float");
impl_float_typed!(TypedFloat64, f64, "must be a double");

macro_rules! impl_numeric_read_js {
  ($($tag:ident, $ty:ty);+ $(;)?) => {
    $(
      impl TypedReadJs for $tag {
        unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
          let value = unsafe { read_abi_value::<$ty>(pointer) };
          low::to_unknown(env, value as f64)
        }
      }
    )+
  };
}

impl_numeric_read_js!(
  TypedInt8, i8;
  TypedUint8, u8;
  TypedInt16, i16;
  TypedUint16, u16;
  TypedInt32, i32;
  TypedUint32, u32;
  TypedFloat32, f32;
  TypedFloat64, f64;
);

impl TypedReadJs for TypedPointer {
  unsafe fn read_js(&self, env: &Env, pointer: *const c_void) -> Result<Unknown<'static>> {
    let value = unsafe { read_abi_value::<usize>(pointer) };
    low::to_unknown(env, BigInt::from(value as u64))
  }
}

impl TypedWriteJs for TypedPointer {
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
}

impl TypedReadJs for TypedVoid {
  unsafe fn read_js(&self, env: &Env, _pointer: *const c_void) -> Result<Unknown<'static>> {
    low::to_unknown(env, ())
  }
}

impl TypedWriteJs for TypedVoid {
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
