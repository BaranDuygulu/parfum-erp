import { Compass } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { usePageTitle } from '@/hooks'

export default function NotFoundPage() {
  usePageTitle('Sayfa bulunamadı')
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Compass className="size-6" />
      </div>
      <h1 className="text-lg font-semibold">Sayfa bulunamadı</h1>
      <p className="max-w-sm text-sm text-muted-foreground">Aradığınız sayfa taşınmış veya hiç var olmamış olabilir.</p>
      <Button asChild variant="outline">
        <Link to="/">Ana sayfaya dön</Link>
      </Button>
    </div>
  )
}
