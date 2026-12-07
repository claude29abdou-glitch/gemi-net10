import { NextResponse } from 'next/server';

// Several people can now edit at the same time. An edit form sends back the updated_at value
// of the record it was opened with (expected_updated_at); if the record changed since, the save
// is refused instead of silently overwriting the other person's changes.
// Requests without expected_updated_at (older screens, scripts) are not checked.
export function editConflictResponse(currentUpdatedAt, expectedUpdatedAt) {
  if (!expectedUpdatedAt) return null;
  if (String(currentUpdatedAt ?? '') === String(expectedUpdatedAt)) return null;
  return NextResponse.json({
    error: 'Cet élément a été modifié par un autre utilisateur depuis son ouverture. Fermez la fenêtre, actualisez la page puis refaites vos modifications. / تم تعديل هذا العنصر من طرف مستخدم آخر منذ فتحه. أغلق النافذة وحدّث الصفحة ثم أعد التعديل.',
    conflict: true,
  }, { status: 409 });
}
