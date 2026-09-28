import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { ean13Geometry } from './ean13'

interface Ean13BarcodeProps {
  code: string
  /** Rakamları çizginin altına bas. */
  showText?: boolean
  className?: string
}

/**
 * EAN-13 barkodunu saf SVG olarak çizer. Barkod temadan bağımsız olarak beyaz zemin üzerinde siyah çizilir
 * (okuyucuların güvenilir okuması için); koyu temada da basılı bir etiket gibi görünür.
 */
export function Ean13Barcode({ code, showText = true, className }: Ean13BarcodeProps) {
  const geometry = useMemo(() => ean13Geometry(code, showText), [code, showText])

  if (!geometry) {
    return (
      <div className={cn('rounded-md border border-dashed px-3 py-2 text-center text-xs text-muted-foreground', className)}>
        <span className="font-mono text-foreground">{code}</span>
        <span className="block">Geçerli bir EAN-13 değil; çizgi görseli oluşturulamaz.</span>
      </div>
    )
  }

  return (
    <svg
      viewBox={`0 0 ${geometry.width} ${geometry.height}`}
      role="img"
      aria-label={`EAN-13 barkod ${code}`}
      shapeRendering="crispEdges"
      className={cn('block h-auto w-full rounded-sm', className)}
    >
      <rect width={geometry.width} height={geometry.height} fill="#fff" />
      <g fill="#000">
        {geometry.bars.map((bar) => (
          <rect key={bar.x} x={bar.x} y={geometry.top} width={bar.width} height={bar.height} />
        ))}
      </g>
      {geometry.digits.length > 0 && (
        <g fill="#000" fontFamily="ui-monospace, 'SFMono-Regular', Menlo, Consolas, monospace" fontSize={geometry.fontSize}>
          {geometry.digits.map((digit, index) => (
            <text key={index} x={digit.x} y={geometry.textY} textAnchor="middle">
              {digit.text}
            </text>
          ))}
        </g>
      )}
    </svg>
  )
}
