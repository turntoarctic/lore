/** 色板(参考 NotebookConsole 的 SWATCHES,靛蓝在首位,即建本默认色):
 *  radiogroup 圆点,选中加环形。 */
const SWATCHES = [
  "#6366F1",
  "#4F86F7",
  "#1FB5A8",
  "#43B05C",
  "#EAA221",
  "#F07B3F",
  "#E8577A",
  "#8E6CF0",
  "#6B7A90",
];

export const DEFAULT_NOTEBOOK_COLOR = SWATCHES[0];

export default function ColorSwatches({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (color: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {SWATCHES.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-label={color}
          aria-checked={value === color}
          onClick={() => onChange(color)}
          style={{ backgroundColor: color }}
          className="h-5.5 w-5.5 rounded-full ring-offset-2 ring-offset-background transition-transform hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring aria-checked:ring-2 aria-checked:ring-foreground/45"
        />
      ))}
    </div>
  );
}
