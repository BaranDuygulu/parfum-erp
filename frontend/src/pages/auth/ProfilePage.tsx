import { PageHeader, SectionCard, DetailList } from '@/components/data/layout-blocks'
import { usePageTitle } from '@/hooks'
import { useAuth } from '@/lib/auth'
import { PasswordChangeForm } from '@/pages/auth/PasswordChangeForm'

export default function ProfilePage() {
  usePageTitle('Profil')
  const { user } = useAuth()
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="Profilim" description="Hesap bilgileriniz ve şifre değişikliği." />
      <div className="grid gap-5 md:grid-cols-2">
        <SectionCard title="Hesap">
          <DetailList
            columns={1}
            items={[
              { label: 'Ad soyad', value: user?.fullName },
              { label: 'E-posta', value: user?.email },
              { label: 'Rol', value: user?.roleNames.join(', ') },
              { label: 'Yetki sayısı', value: user?.permissions.length },
            ]}
          />
        </SectionCard>
        <SectionCard title="Şifre değiştir" description="Değişiklik sonrası diğer cihazlardaki oturumlar kapanır.">
          <PasswordChangeForm />
        </SectionCard>
      </div>
    </div>
  )
}
