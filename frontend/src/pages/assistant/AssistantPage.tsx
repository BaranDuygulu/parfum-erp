import { useMutation, useQuery } from '@tanstack/react-query'
import { AlertTriangle, ArrowRight, ArrowUp, Bot, Database, Loader2, RotateCcw, ShieldCheck, Sparkles, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Link } from 'react-router'
import { StatusBadge } from '@/components/data/badges'
import { PageHeader } from '@/components/data/layout-blocks'
import { useConfirm } from '@/components/forms/confirm'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'
import { useLocalStorage, usePageTitle } from '@/hooks'
import { errorMessage } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { formatDateTime, initials } from '@/lib/format'
import { cn } from '@/lib/utils'
import { assistantApi, keys } from '@/services'
import type { AssistantAnswer } from '@/types'
import { MiniTable, RichText } from './RichText'

interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  at: string
  answer?: AssistantAnswer
  /** Hata mesajıysa, tekrar denenecek soru. */
  failedQuestion?: string
}

const MAX_LENGTH = 500
const MAX_HISTORY = 60

/** Backend örnek listesi alınamazsa gösterilecek, kural tabanlı motorun anladığı sorular. */
const FALLBACK_EXAMPLES = [
  'Bu ay kaç TL satış yaptık?',
  'En çok hangi parfüm satıldı?',
  'Hangi hammaddeler kritik?',
  'Vadesi geçen alacaklar',
  'Toptan müşterilerden en yüksek borç kimde?',
  'Bekleyen siparişler',
  'Bu ay kaç adet üretim yaptık?',
  'Bu ay ne kadar kâr ettik?',
]

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** Yalnız uygulama içi yollar bağlantı olur (dış adres / "//" ile başlayan yollar reddedilir). */
const safeInternalLink = (link: string | null) => (link && link.startsWith('/') && !link.startsWith('//') ? link : null)

export default function AssistantPage() {
  usePageTitle('Akıllı asistan')
  const { user } = useAuth()
  const confirm = useConfirm()
  const [messages, setMessages] = useLocalStorage<ChatMessage[]>(`perp.assistant.history.${user?.id ?? 0}`, [])
  const [text, setText] = useState('')
  const endRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  const info = useQuery({ queryKey: [keys.assistant, 'info'], queryFn: assistantApi.info, staleTime: 10 * 60_000 })
  const examples = info.data?.examples?.length ? info.data.examples : FALLBACK_EXAMPLES

  const ask = useMutation({
    mutationFn: (question: string) => assistantApi.ask(question),
    onSuccess: (answer) => {
      setMessages((list) => [...list, { id: newId(), role: 'assistant' as const, text: answer.answer, at: new Date().toISOString(), answer }].slice(-MAX_HISTORY))
    },
    onError: (error, question) => {
      setMessages((list) => [...list, { id: newId(), role: 'assistant' as const, text: errorMessage(error), at: new Date().toISOString(), failedQuestion: question }].slice(-MAX_HISTORY))
    },
  })

  const send = (raw: string) => {
    const question = raw.trim().slice(0, MAX_LENGTH)
    if (!question || ask.isPending) return
    setMessages((list) => [...list, { id: newId(), role: 'user' as const, text: question, at: new Date().toISOString() }].slice(-MAX_HISTORY))
    setText('')
    ask.mutate(question)
  }

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages.length, ask.isPending])

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault()
      send(text)
    }
  }

  const clear = async () => {
    if (await confirm({ title: 'Sohbet temizlensin mi?', description: 'Bu cihazda saklanan sohbet geçmişi silinir.', confirmText: 'Temizle', destructive: true })) {
      setMessages([])
      ask.reset()
    }
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && m.answer)
  const lastQuestion = [...messages].reverse().find((m) => m.role === 'user')?.text
  const lastUnknown = !!lastAssistant?.answer && isUnknown(lastAssistant.answer)
  const followUps = lastUnknown ? [] : (lastAssistant?.answer?.suggestions ?? []).filter((s) => s !== lastQuestion).slice(0, 4)
  const engine = info.data?.engine
  const usesModel = info.data?.languageModelConfigured ?? false

  return (
    <div className="flex min-h-[calc(100dvh-11.5rem)] flex-col md:min-h-[calc(100dvh-7.5rem)]">
      <PageHeader
        title="Akıllı asistan"
        description="İşletme verileriniz hakkında Türkçe soru sorun. Cevaplar yalnızca sistemdeki gerçek kayıtlardan üretilir."
        badge={
          info.isLoading ? (
            <Skeleton className="h-6 w-24 rounded-full" />
          ) : engine ? (
            <StatusBadge tone={usesModel ? 'gold' : 'neutral'}>{engine}</StatusBadge>
          ) : null
        }
        actions={
          messages.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => void clear()}>
              <Trash2 /> Sohbeti temizle
            </Button>
          )
        }
      />

      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
        {messages.length === 0 ? (
          <Welcome examples={examples} loading={info.isLoading} onPick={send} usesModel={usesModel} />
        ) : (
          <ol className="flex-1 space-y-5 pb-4" aria-live="polite" aria-label="Sohbet">
            {messages.map((m) => (
              <li key={m.id}>
                {m.role === 'user' ? (
                  <UserBubble text={m.text} at={m.at} name={user?.fullName ?? ''} />
                ) : (
                  <AssistantBubble
                    message={m}
                    onRetry={m.failedQuestion ? () => send(m.failedQuestion!) : undefined}
                    onAsk={send}
                    busy={ask.isPending}
                  />
                )}
              </li>
            ))}
            {ask.isPending && (
              <li>
                <TypingBubble />
              </li>
            )}
          </ol>
        )}
        <div ref={endRef} className="scroll-mb-44" />

        {/* Mobilde alt menünün üstünde, geniş ekranda sayfa altında yapışık giriş kutusu */}
        <div className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom)+0.5rem)] z-10 -mx-1 mt-2 bg-gradient-to-t from-background via-background to-background/0 px-1 pt-3 md:bottom-4">
          {messages.length > 0 && followUps.length > 0 && !ask.isPending && (
            <div className="mb-2 flex gap-2 overflow-x-auto pb-1 no-scrollbar">
              {followUps.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => send(s)}
                  className="shrink-0 rounded-full border bg-card px-3 py-1.5 text-xs whitespace-nowrap text-muted-foreground shadow-soft transition-colors hover:border-foreground/20 hover:text-foreground"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          <form
            className="flex items-end gap-2 rounded-2xl border bg-card p-2 shadow-lift focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/30"
            onSubmit={(e) => {
              e.preventDefault()
              send(text)
            }}
          >
            <Textarea
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value.slice(0, MAX_LENGTH))}
              onKeyDown={onKeyDown}
              onFocus={() => window.setTimeout(() => inputRef.current?.scrollIntoView({ block: 'nearest' }), 250)}
              rows={1}
              maxLength={MAX_LENGTH}
              placeholder="Bir soru yazın… (ör. Bu ay en çok satan ürün hangisi?)"
              aria-label="Asistana soru"
              className="max-h-40 min-h-10 resize-none border-0 bg-transparent px-2 py-2 shadow-none focus-visible:ring-0 dark:bg-transparent"
            />
            <Button type="submit" size="icon" className="shrink-0 rounded-xl" disabled={!text.trim() || ask.isPending} aria-label="Gönder">
              {ask.isPending ? <Loader2 className="animate-spin" /> : <ArrowUp />}
            </Button>
          </form>
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1 text-[11px] text-muted-foreground">
            <span className="hidden sm:inline">Enter gönderir · Shift+Enter yeni satır</span>
            <span className="inline-flex items-center gap-1 sm:hidden">
              <ShieldCheck className="size-3" /> Yalnız gerçek veri
            </span>
            {text.length > MAX_LENGTH - 100 && <span className="tabular">{text.length}/{MAX_LENGTH}</span>}
          </div>
        </div>
      </div>
    </div>
  )
}

function Welcome({ examples, loading, onPick, usesModel }: { examples: string[]; loading: boolean; onPick: (q: string) => void; usesModel: boolean }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center py-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-2xl bg-gold-soft text-gold ring-1 ring-gold/20">
        <Sparkles className="size-5" />
      </div>
      <h2 className="mt-4 text-lg font-semibold tracking-tight">Ne öğrenmek istersiniz?</h2>
      <p className="mt-1.5 max-w-md text-sm text-muted-foreground">
        Satış, stok, üretim, alacak ve sipariş sorularınızı veritabanındaki kayıtlarla cevaplar. Soruyu verilerle eşleştiremezse tahmin
        yürütmez, bilmediğini söyler; yetkiniz olmayan bilgiyi göstermez.
      </p>
      <div className="mt-6 grid w-full gap-2 sm:grid-cols-2">
        {loading
          ? Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-11 rounded-xl" />)
          : examples.slice(0, 8).map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onPick(q)}
                className="group flex items-center justify-between gap-3 rounded-xl border bg-card px-4 py-3 text-left text-sm shadow-soft transition-all hover:border-foreground/15 hover:shadow-lift"
              >
                <span className="min-w-0">{q}</span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </button>
            ))}
      </div>
      <p className="mt-5 inline-flex items-center gap-1.5 text-xs text-muted-foreground">
        <Database className="size-3.5" />
        {usesModel
          ? 'Dil modeli yalnızca sistemin veri araçlarıyla okur; araç sonucu olmayan bilgiyi üretmez.'
          : 'Kural tabanlı motor: soruyu tanıdığı niyetlerle eşleştirir, tanımadığında örnek sorular önerir.'}
      </p>
    </div>
  )
}

function UserBubble({ text, at, name }: { text: string; at: string; name: string }) {
  return (
    <div className="flex items-end justify-end gap-2">
      <div className="max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground shadow-soft">
        <p className="break-words whitespace-pre-wrap">{text}</p>
        <time className="mt-1 block text-right text-[10px] opacity-60" dateTime={at}>{formatDateTime(at)}</time>
      </div>
      <span className="hidden size-7 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground sm:flex" aria-hidden>
        {initials(name) || '?'}
      </span>
    </div>
  )
}

function AssistantAvatar({ tone = 'default' }: { tone?: 'default' | 'danger' }) {
  return (
    <span
      className={cn(
        'flex size-7 shrink-0 items-center justify-center rounded-full ring-1',
        tone === 'danger' ? 'bg-danger-soft text-danger ring-danger/20' : 'bg-gold-soft text-gold ring-gold/20',
      )}
      aria-hidden
    >
      {tone === 'danger' ? <AlertTriangle className="size-3.5" /> : <Bot className="size-3.5" />}
    </span>
  )
}

/** Kural tabanlı motor soruyu verilerle eşleştiremediğinde niyet, tablo ve kaynak döndürmez. */
const isUnknown = (answer: AssistantAnswer) => answer.intent === null && answer.tables.length === 0 && answer.sources.length === 0

function AssistantBubble({ message, onRetry, onAsk, busy }: { message: ChatMessage; onRetry?: () => void; onAsk: (q: string) => void; busy: boolean }) {
  const answer = message.answer
  if (!answer) {
    return (
      <div className="flex items-start gap-2">
        <AssistantAvatar tone="danger" />
        <div className="max-w-[85%] rounded-2xl rounded-tl-md border border-danger/25 bg-danger-soft px-4 py-3 text-sm">
          <p className="font-medium text-danger">Cevap alınamadı.</p>
          <p className="mt-0.5 text-muted-foreground">{message.text}</p>
          {onRetry && (
            <Button variant="outline" size="sm" className="mt-2.5" onClick={onRetry} disabled={busy}>
              <RotateCcw /> Tekrar dene
            </Button>
          )}
        </div>
      </div>
    )
  }

  const link = safeInternalLink(answer.link)
  const unknown = isUnknown(answer)
  const forbidden = answer.intent === 'forbidden'
  return (
    <div className="flex items-start gap-2">
      <AssistantAvatar />
      <div className="min-w-0 max-w-[92%] flex-1 sm:max-w-[85%] sm:flex-none">
        <div className="rounded-2xl rounded-tl-md border bg-card px-4 py-3 shadow-soft">
          <RichText text={answer.answer} />
          {answer.tables.map((t, i) => (
            <div key={i} className="mt-3">
              <MiniTable columns={t.columns} rows={t.rows} />
            </div>
          ))}
          {unknown && answer.suggestions.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {answer.suggestions.slice(0, 8).map((s) => (
                <button
                  key={s}
                  type="button"
                  disabled={busy}
                  onClick={() => onAsk(s)}
                  className="rounded-full border bg-surface px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:border-foreground/20 hover:text-foreground disabled:opacity-50"
                >
                  {s}
                </button>
              ))}
            </div>
          )}
          {link && (
            <Button asChild variant="outline" size="sm" className="mt-3">
              <Link to={link}>
                İlgili ekranı aç <ArrowRight />
              </Link>
            </Button>
          )}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-[11px] text-muted-foreground">
          <StatusBadge tone={forbidden ? 'warning' : answer.engine.startsWith('Claude') ? 'gold' : 'muted'} className="h-5 px-2 text-[10.5px]">
            {answer.engine}
          </StatusBadge>
          {answer.sources.length > 0 ? (
            <span className="inline-flex items-center gap-1">
              <Database className="size-3" /> Kaynak: {answer.sources.join(', ')}
            </span>
          ) : unknown ? (
            <span>Veriyle eşleşmedi — tahmin yürütülmedi</span>
          ) : null}
          <time dateTime={message.at}>{formatDateTime(message.at)}</time>
        </div>
      </div>
    </div>
  )
}

function TypingBubble() {
  return (
    <div className="flex items-start gap-2" role="status" aria-label="Asistan cevap hazırlıyor">
      <AssistantAvatar />
      <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-md border bg-card px-4 py-3.5 shadow-soft">
        {[0, 1, 2].map((i) => (
          <span key={i} className="size-1.5 animate-bounce rounded-full bg-muted-foreground/70" style={{ animationDelay: `${i * 150}ms` }} />
        ))}
        <span className="ml-2 text-xs text-muted-foreground">Veriler okunuyor…</span>
      </div>
    </div>
  )
}
