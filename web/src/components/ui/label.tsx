import * as React from "react";

import { cn } from "@/lib/utils";

// 官方 shadcn label 原语的免依赖适配:官方用 @radix-ui/react-label,
// 此处换原生 label 保留同款样式类(项目不引新依赖)。
function Label({ className, ...props }: React.ComponentProps<"label">) {
  return (
    <label
      data-slot="label"
      className={cn(
        "flex select-none items-center gap-2 text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70",
        className,
      )}
      {...props}
    />
  );
}

export { Label };
