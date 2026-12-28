import { cn } from "@/lib/utils";
import { initials } from "@/lib/utils";

/** Avatar initiales (photos optionnelles en base). */
export function UserAvatar({
  name,
  photo,
  className,
  color = "#065f46",
}: {
  name: string;
  photo?: string | null;
  className?: string;
  color?: string;
}) {
  if (photo) {
    return (
      <img src={photo} alt={name} className={cn("h-10 w-10 rounded-full object-cover", className)} />
    );
  }
  return (
    <span
      className={cn("inline-flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold text-white", className)}
      style={{ backgroundColor: color }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

const AVATAR_COLORS = ["#065f46", "#b45309", "#7c2d12", "#4c1d95", "#155e75", "#9d174d"];

export function colorForId(id: string) {
  return AVATAR_COLORS[id.charCodeAt(0) % AVATAR_COLORS.length];
}
