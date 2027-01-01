import assert from 'node:assert/strict';
import test from 'node:test';
import { renderNotificationTemplate } from './notificationTemplates.ts';

test('renders custom notification templates with event and project details', () => {
  assert.equal(
    renderNotificationTemplate('À découvrir : {title}, prévu le {date} ({title})', 'Atelier Git', '12 janvier'),
    'À découvrir : Atelier Git, prévu le 12 janvier (Atelier Git)'
  );
});

test('leaves optional date placeholders empty for project notifications', () => {
  assert.equal(
    renderNotificationTemplate('Projet {title} — {date}', 'Campus connecté'),
    'Projet Campus connecté — '
  );
});
