const CHOICES = [100, 250, 500, 1000, 2000, 5000]

export function MoveTimeSelect({ value, onChange }: { value: number; onChange: (ms: number) => void }) {
  return (
    <label className="inline">
      Time per position
      <select value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {CHOICES.map((ms) => <option key={ms} value={ms}>{ms / 1000} s</option>)}
      </select>
    </label>
  )
}
