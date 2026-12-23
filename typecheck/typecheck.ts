import * as ffi from "@mmty/napi-ffi";

// Compile-time checks for signature tuple inference; this module is not executed.
export function typecheckSignatures(): void {
  const dlopenResult = ffi.dlopen("lib", {
    add: { arguments: ["i32", "i32"], return: "i32" },
    concat: { arguments: ["string", "string"], return: "pointer" },
  });
  const dlopenAddArgs: Parameters<typeof dlopenResult.functions.add> = [10, 32];
  const dlopenConcatArgs: Parameters<
    typeof dlopenResult.functions.concat
  > = ["foo", "bar"];
  void dlopenAddArgs;
  void dlopenConcatArgs;

  const lib = new ffi.DynamicLibrary("lib");
  const fn = lib.getFunction("add", {
    arguments: ["i32", "string"],
    return: "i32",
  });
  const getFunctionArgs: Parameters<typeof fn> = [10, "x"];
  void getFunctionArgs;

  const toFunction = lib.toFunction(1n, {
    arguments: ["i32"],
    return: "i32",
  });
  const toFunctionArgs: Parameters<typeof toFunction> = [10];
  void toFunctionArgs;

  const functions = lib.getFunctions({
    add: { arguments: ["i32", "i32"], return: "i32" },
  });
  const getFunctionsArgs: Parameters<typeof functions.add> = [10, 32];
  void getFunctionsArgs;

  lib.registerCallback(
    { arguments: ["i32", "i32"], return: "i32" },
    (a, b) => {
      const args: [number, number] = [a, b];
      void args;
      return a;
    },
  );
}
