import { CalendarIcon } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { tr } from 'date-fns/locale'
import { Button } from '@/components/ui/button'
import { Calendar } from '@/components/ui/calendar'
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from '@/components/ui/input-group'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatDate, toIsoDate } from '@/lib/format'
import { cn } from '@/lib/utils'

interface FieldProps {
  label?: ReactNode
  htmlFor?: string
  error?: string
  hint?: ReactNode
  required?: boolean
  children: ReactNode
  className?: string
}

/** Etiket + kontrol + hata mesajı. */
export function Field({ label, htmlFor, error, hint, required, children, className }: FieldProps) {
  return (
    <div className={cn('space-y-1.5', className)}>
      {label && (
        <Label htmlFor={htmlFor} className="text-[0.8rem]">
          {label}
          {required && <span className="text-danger">*</span>}
        </Label>
      )}
      {children}
      {error ? <p className="text-xs text-danger">{error}</p> : hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

/** "1.234,56" veya "1234.56" → 1234.56 */
export function parseDecimal(text: string): number | null {
  const trimmed = text.trim()
  if (!trimmed) return null
  const normalized = trimmed.includes(',') ? trimmed.replace(/\./g, '').replace(',', '.') : trimmed
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

function display(value: number | null | undefined, decimals: number) {
  if (value === null || value === undefined) return ''
  return String(Number(value.toFixed(decimals))).replace('.', ',')
}

interface NumberInputProps {
  value: number | null | undefined
  onChange: (value: number | null) => void
  id?: string
  decimals?: number
  prefix?: string
  suffix?: string
  placeholder?: string
  min?: number
  className?: string
  disabled?: boolean
  invalid?: boolean
  autoFocus?: boolean
  onEnter?: () => void
}

/** Türkçe ondalık virgülü destekleyen sayı girişi (para, miktar, oran). */
export function NumberInput({
  value, onChange, id, decimals = 2, prefix, suffix, placeholder, min, className, disabled, invalid, autoFocus, onEnter,
}: NumberInputProps) {
  const [text, setText] = useState(display(value, decimals))
  useEffect(() => {
    const parsed = parseDecimal(text)
    if (parsed !== (value ?? null)) setText(display(value, decimals))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, decimals])

  return (
    <InputGroup className={className}>
      {prefix && (
        <InputGroupAddon>
          <InputGroupText>{prefix}</InputGroupText>
        </InputGroupAddon>
      )}
      <InputGroupInput
        id={id}
        inputMode="decimal"
        value={text}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="tabular"
        onChange={(e) => {
          const next = e.target.value.replace(/[^\d.,-]/g, '')
          setText(next)
          const parsed = parseDecimal(next)
          onChange(parsed === null ? null : min !== undefined ? Math.max(min, parsed) : parsed)
        }}
        onBlur={() => setText(display(parseDecimal(text), decimals))}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onEnter) {
            e.preventDefault()
            onEnter()
          }
        }}
        onFocus={(e) => e.currentTarget.select()}
      />
      {suffix && (
        <InputGroupAddon align="inline-end">
          <InputGroupText>{suffix}</InputGroupText>
        </InputGroupAddon>
      )}
    </InputGroup>
  )
}

export interface Option<V extends string = string> {
  value: V
  label: ReactNode
  description?: string
}

interface SelectFieldProps<V extends string> {
  value: V | null | undefined
  onChange: (value: V | null) => void
  options: Option<V>[]
  placeholder?: string
  /** Boş seçenek (Tümü / Seçilmedi) göster. */
  emptyLabel?: string
  id?: string
  className?: string
  disabled?: boolean
  size?: 'sm' | 'default'
}

const EMPTY = '__empty__'

export function SelectField<V extends string>({
  value, onChange, options, placeholder = 'Seçin', emptyLabel, id, className, disabled, size,
}: SelectFieldProps<V>) {
  return (
    <Select value={value ?? (emptyLabel ? EMPTY : undefined)} onValueChange={(v) => onChange(v === EMPTY ? null : (v as V))} disabled={disabled}>
      <SelectTrigger id={id} className={cn('w-full', className)} size={size}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {emptyLabel && <SelectItem value={EMPTY}>{emptyLabel}</SelectItem>}
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

interface DatePickerProps {
  value: string | null | undefined
  onChange: (value: string | null) => void
  placeholder?: string
  className?: string
  id?: string
  disabled?: boolean
  clearable?: boolean
}

/** Tarih seçici; değer yyyy-MM-dd. */
export function DatePicker({ value, onChange, placeholder = 'Tarih seçin', className, id, disabled, clearable }: DatePickerProps) {
  const [open, setOpen] = useState(false)
  const selected = value ? new Date(`${value}T00:00:00`) : undefined
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button id={id} variant="outline" disabled={disabled} className={cn('w-full justify-start bg-card font-normal', !value && 'text-muted-foreground', className)}>
          <CalendarIcon className="text-muted-foreground" />
          {value ? formatDate(value) : placeholder}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={tr}
          selected={selected}
          defaultMonth={selected}
          onSelect={(date) => {
            onChange(date ? toIsoDate(date) : null)
            setOpen(false)
          }}
        />
        {clearable && value && (
          <div className="border-t p-2">
            <Button variant="ghost" size="sm" className="w-full" onClick={() => { onChange(null); setOpen(false) }}>
              Tarihi temizle
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  )
}
