-- Default questions. Run once on a fresh database; re-running fails on the
-- primary keys instead of creating duplicates.
INSERT INTO questions (id, text, answer_type, active, created_at) VALUES
  (1, 'امروز از ۱ تا ۵ به رابطه ات با {پارتنر} چه امتیازی میدی؟', 'scale', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (2, 'مهمترین حرفی که می خوای به {پارتنر} بزنی چیه؟', 'text', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (3, 'حس میکنی چه موضوعی هست که دوست داری درباره اش با {پارتنر} حرف بزنی؟', 'text', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (4, 'آیا این روزا چیزی توی رابطه ات با {پارتنر} نگرانت کرده است؟', 'text', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (5, 'آخرین بار راجع به چه موضوعی با {پارتنر} صحبت کردی؟', 'text', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

INSERT INTO follow_ups (question_id, text, position, max_score) VALUES
  (1, 'چه چیزی باعث شد این امتیاز رو بهش بدی؟', 0, NULL),
  (1, 'اگر {پارتنر} چه کاری انجام بده می تونه این نمره رو بالا ببره؟', 1, 4),
  (5, 'این مکالمه تون چه حسی بهت داد؟', 0, NULL);

INSERT INTO daily_questions (question_id, text, category, dyad_type, answer_type, active, created_at) VALUES
  (1, 'امروز از ۱ تا ۵ به رابطه ات با {پارتنر} چه امتیازی میدی؟', 'general', 'all', 'scale', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (2, 'مهمترین حرفی که می خوای به {پارتنر} بزنی چیه؟', 'general', 'all', 'text', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (3, 'حس میکنی چه موضوعی هست که دوست داری درباره اش با {پارتنر} حرف بزنی؟', 'general', 'all', 'text', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (4, 'آیا این روزا چیزی توی رابطه ات با {پارتنر} نگرانت کرده است؟', 'general', 'all', 'text', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  (5, 'آخرین بار راجع به چه موضوعی با {پارتنر} صحبت کردی؟', 'general', 'all', 'text', 1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

INSERT INTO question_follow_ups (question_id, text, position, max_score) VALUES
  (1, 'چه چیزی باعث شد این امتیاز رو بهش بدی؟', 0, NULL),
  (1, 'اگر {پارتنر} چه کاری انجام بده می تونه این نمره رو بالا ببره؟', 1, 4),
  (5, 'این مکالمه تون چه حسی بهت داد؟', 0, NULL);
