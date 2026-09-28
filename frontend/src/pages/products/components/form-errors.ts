import type { FieldValues, Path, UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'
import { ApiError, errorMessage } from '@/lib/api'

/**
 * Sunucu doğrulama hatalarını (problem.errors: { "variants[0].sku": ["..."] }) form alanlarına yazar.
 * Alana eşlenemeyen ya da alan bazlı olmayan hatalar bildirim olarak gösterilir.
 * @param knownFields formda gerçekten bulunan kök alan adları (eşlenemeyen anahtar bildirime düşer)
 */
export function applyServerErrors<T extends FieldValues, TOut extends FieldValues = T>(
  form: UseFormReturn<T, unknown, TOut>,
  error: unknown,
  knownFields: string[],
) {
  if (error instanceof ApiError && error.errors && Object.keys(error.errors).length > 0) {
    let mapped = 0
    const unmapped: string[] = []
    for (const [key, messages] of Object.entries(error.errors)) {
      const path = key.replace(/\[(\d+)\]/g, '.$1')
      const root = path.split('.')[0]
      const message = messages[0]
      if (!message) continue
      if (knownFields.includes(root)) {
        form.setError(path as Path<T>, { type: 'server', message }, { shouldFocus: mapped === 0 })
        mapped++
      } else {
        unmapped.push(message)
      }
    }
    if (unmapped.length > 0 || mapped === 0) toast.error(unmapped[0] ?? error.message)
    else toast.error('Girilen bilgileri kontrol edin.', { description: error.message })
    return
  }
  toast.error(errorMessage(error))
}
