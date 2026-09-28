import { Fragment, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * Asistan cevapları için küçük ve güvenli biçimlendirici. HTML yorumlanmaz (dangerouslySetInnerHTML yok):
 * metin React düğümlerine bölünür. Desteklenen: **kalın**, `kod`, "- " / "* " / "• " madde listesi,
 * "1. " numaralı liste, "# " başlık, "| a | b |" basit tablo; boş satır paragraf ayırır.
 */

type Block =
  | { type: 'p'; lines: string[] }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  | { type: 'h'; text: string }
  | { type: 'table'; rows: string[][] }

const bulletRe = /^\s*[-*•]\s+(.*)$/
const orderedRe = /^\s*\d+[.)]\s+(.*)$/
const headingRe = /^\s*#{1,6}\s+(.*)$/
const tableRe = /^\s*\|.*\|\s*$/
const tableSeparatorRe = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/

function parseBlocks(text: string): Block[] {
  const blocks: Block[] = []
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let current: Block | null = null
  const flush = () => {
    if (current) blocks.push(current)
    current = null
  }

  for (const raw of lines) {
    const line = raw.trimEnd()
    if (!line.trim()) {
      flush()
      continue
    }
    const bullet = bulletRe.exec(line)
    const ordered = orderedRe.exec(line)
    const heading = headingRe.exec(line)
    if (tableRe.test(line)) {
      if (tableSeparatorRe.test(line)) continue
      const cells = line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim())
      if (current?.type !== 'table') {
        flush()
        current = { type: 'table', rows: [] }
      }
      current.rows.push(cells)
    } else if (heading) {
      flush()
      blocks.push({ type: 'h', text: heading[1] })
    } else if (bullet) {
      if (current?.type !== 'ul') {
        flush()
        current = { type: 'ul', items: [] }
      }
      current.items.push(bullet[1])
    } else if (ordered) {
      if (current?.type !== 'ol') {
        flush()
        current = { type: 'ol', items: [] }
      }
      current.items.push(ordered[1])
    } else {
      if (current?.type !== 'p') {
        flush()
        current = { type: 'p', lines: [] }
      }
      current.lines.push(line.trim())
    }
  }
  flush()
  return blocks
}

/** Satır içi biçim: **kalın**, __kalın__, `kod`. */
function inline(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`)/g)
  return parts.map((part, i) => {
    if (!part) return null
    if ((part.startsWith('**') && part.endsWith('**')) || (part.startsWith('__') && part.endsWith('__'))) {
      return <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>
    }
    if (part.startsWith('`') && part.endsWith('`')) {
      return <code key={i} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]">{part.slice(1, -1)}</code>
    }
    return <Fragment key={i}>{part}</Fragment>
  })
}

const numericCell = /^[-−+]?[\d.,\s%₺]+(TL|adet|gün|ml)?$/i

export function RichText({ text, className }: { text: string; className?: string }) {
  const blocks = parseBlocks(text)
  return (
    <div className={cn('space-y-2.5 text-sm leading-relaxed', className)}>
      {blocks.map((block, i) => {
        switch (block.type) {
          case 'h':
            return <p key={i} className="font-semibold text-foreground">{inline(block.text)}</p>
          case 'ul':
            return (
              <ul key={i} className="list-disc space-y-1 pl-5 marker:text-muted-foreground">
                {block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}
              </ul>
            )
          case 'ol':
            return (
              <ol key={i} className="list-decimal space-y-1 pl-5 marker:text-muted-foreground">
                {block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}
              </ol>
            )
          case 'table':
            return <MiniTable key={i} columns={block.rows[0] ?? []} rows={block.rows.slice(1)} />
          default:
            return (
              <p key={i}>
                {block.lines.map((line, j) => (
                  <Fragment key={j}>
                    {j > 0 && <br />}
                    {inline(line)}
                  </Fragment>
                ))}
              </p>
            )
        }
      })}
    </div>
  )
}

/** Basit veri tablosu (asistan araç tabloları ve metin içi tablolar). Sayısal görünen hücreler sağa hizalanır. */
export function MiniTable({ columns, rows }: { columns: string[]; rows: string[][] }) {
  const numericColumns = columns.map((_, c) => rows.length > 0 && rows.every((r) => !r[c] || numericCell.test(r[c].trim())))
  return (
    <div className="overflow-x-auto rounded-lg border scrollbar-thin">
      <table className="w-full text-xs">
        <thead className="bg-surface/70 text-muted-foreground">
          <tr className="border-b">
            {columns.map((c, i) => (
              <th key={i} className={cn('h-8 px-3 font-medium whitespace-nowrap', numericColumns[i] ? 'text-right' : 'text-left')}>{c}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b last:border-0">
              {columns.map((_, c) => (
                <td key={c} className={cn('px-3 py-1.5', numericColumns[c] ? 'text-right whitespace-nowrap tabular' : 'min-w-[7rem]')}>
                  {inline(row[c] ?? '')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
