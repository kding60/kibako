import { Button as ButtonPrimitive } from "@base-ui/react/button";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "cn";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding font-medium text-sm whitespace-nowrap transition-[background-color,border-color,color,box-shadow] duration-150 select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 data-disabled:pointer-events-none data-disabled:cursor-default data-disabled:opacity-50 aria-invalid:border-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-(--shadow-control) hover:bg-[color-mix(in_oklch,var(--primary),var(--foreground)_16%)]",
        outline:
          "border-input bg-card text-foreground shadow-(--shadow-control) hover:border-[color-mix(in_oklch,var(--input),var(--foreground)_35%)] hover:bg-muted aria-expanded:bg-muted",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_6%)]",
        ghost: "text-foreground/80 hover:bg-foreground/6 hover:text-foreground aria-expanded:bg-foreground/6",
        destructive:
          "bg-destructive text-destructive-foreground shadow-(--shadow-control) hover:bg-[color-mix(in_oklch,var(--destructive),var(--foreground)_16%)]",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 gap-2 px-3.5 sm:h-9",
        xs: "h-7 gap-1 px-2 text-xs [&_svg:not([class*='size-'])]:size-3.5",
        sm: "h-10 gap-1.5 px-3 sm:h-8 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-11 gap-2 px-4 sm:h-10",
        icon: "size-10 sm:size-9",
        "icon-xs": "size-7 [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm": "size-10 sm:size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

/**
 * `busy`: the button's own action is running. It is shown disabled and ignores presses but stays
 * focusable (`aria-disabled`, not `disabled`), so keyboard focus is not thrown back to the top of
 * the page while a save is in flight.
 */
function Button({
  className,
  variant = "default",
  size = "default",
  busy,
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants> & { busy?: boolean | undefined }) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      {...(busy ? { disabled: true, focusableWhenDisabled: true, "aria-busy": true } : {})}
    />
  );
}

export { Button, buttonVariants };
