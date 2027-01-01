export function renderNotificationTemplate(template: string, title: string, date = ''): string {
  return template
    .replaceAll('{title}', title)
    .replaceAll('{date}', date);
}
