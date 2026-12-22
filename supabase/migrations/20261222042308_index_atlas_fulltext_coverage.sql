-- Count the exact current full-text denominator without fetching each paper.
-- Bound lock acquisition so this never queues behind ongoing paper writes.
SET LOCAL lock_timeout = '1s';
SET LOCAL statement_timeout = '10s';
CREATE INDEX papers_current_fulltext_pub_date
  ON public.papers (pub_date)
  WHERE fulltext_available AND integrity_status = 'current' AND pub_date >= DATE '2000-01-01';
