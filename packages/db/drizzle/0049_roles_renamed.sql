-- Clearer role names (December 2026): owner → business_admin, admin → coach,
-- platform → platform_admin. member stays: a member with a coach is a client, without one a
-- user on their own (worked out from users.coach_id, never stored twice). Only updates one
-- column; no table is rebuilt.
UPDATE `users` SET `role` = CASE `role`
  WHEN 'owner' THEN 'business_admin'
  WHEN 'admin' THEN 'coach'
  WHEN 'platform' THEN 'platform_admin'
  ELSE `role`
END
WHERE `role` IN ('owner', 'admin', 'platform');
