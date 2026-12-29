#!/usr/bin/env bash
# ME MEET — build a review request file for external review (ChatGPT).
# Usage: scripts/make-review.sh "عنوان الجولة" [ملفات إضافية...]
# Output: review/requests/YYYY-MM-DD-<slug>.md
# Safety: strips API keys, tokens, .env values, emails, phone numbers before writing.
set -euo pipefail

TITLE="${1:-مراجعة عامة}"
shift || true
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

STAMP="$(date +%Y-%m-%d)"
# slug: ASCII only, fall back to version/date so Arabic titles never break the path
SLUG="$(printf '%s' "$TITLE" | tr -cs 'A-Za-z0-9' '-' | sed 's/^-*//; s/-*$//' | cut -c1-40)"
[ -z "$SLUG" ] && SLUG="v$(git describe --tags --abbrev=0 2>/dev/null | tr -d 'v' || echo 0.1.0)"
OUT="review/requests/${STAMP}-${SLUG}.md"
TMP="$(mktemp)"
trap 'rm -f "$TMP"' EXIT

# Files to include in the review packet (tracked source only, no binaries)
FILES=("$@")
if [ ${#FILES[@]} -eq 0 ]; then
  while IFS= read -r f; do FILES+=("$f"); done < <(
    git ls-files 2>/dev/null | grep -E '\.(html|css|js|json|md|svg|sh)$' | grep -v -E '^(review/(responses|instructions)/|_lab/)' || true
  )
fi

redact() {
  sed -E \
    -e 's/(ghp_|gho_|ghu_|ghs_|ghr_)[A-Za-z0-9]{10,}/[REDACTED_GITHUB_TOKEN]/g' \
    -e 's/github_pat_[A-Za-z0-9_]{10,}/[REDACTED_GITHUB_TOKEN]/g' \
    -e 's/sk-[A-Za-z0-9]{16,}/[REDACTED_API_KEY]/g' \
    -e 's/AIza[0-9A-Za-z_-]{20,}/[REDACTED_GOOGLE_KEY]/g' \
    -e 's/eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/[REDACTED_JWT]/g' \
    -e 's/(SUPABASE_[A-Z_]*KEY|SERVICE_ROLE_KEY|ANON_KEY|API_KEY|SECRET|TOKEN|PASSWORD|PASSCODE)[[:space:]]*[=:][[:space:]]*[^[:space:]]+/\1=[REDACTED]/gI' \
    -e 's/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/[REDACTED_EMAIL]/g' \
    -e 's/\+?[0-9]{2,3}[ -]?1[0-9]{9}/[REDACTED_PHONE]/g' \
    -e 's/\b[0-9]{14,19}\b/[REDACTED_NUMBER]/g'
}

{
  echo "# مراجعة: ${TITLE}"
  echo
  echo "- التاريخ: ${STAMP}"
  echo "- الفرع: $(git rev-parse --abbrev-ref HEAD 2>/dev/null || echo 'n/a')"
  echo "- آخر commit: $(git log -1 --pretty='%h %s' 2>/dev/null || echo 'n/a')"
  echo "- عدد الملفات في الحزمة: ${#FILES[@]}"
  echo
  echo "## ١. ملخص اللي اتعمل"
  echo "<!-- اكتب هنا ٣–٦ أسطر: إيه اللي اتبني في الجولة دي وإيه اللي اتجرب -->"
  echo
  echo "## ٢. أهم الملفات"
  for f in "${FILES[@]}"; do
    [ -f "$f" ] || continue
    echo "- \`$f\` — $(wc -c <"$f") بايت"
  done
  echo
  echo "## ٣. الأخطاء المعروفة"
  echo "<!-- اكتب الأخطاء المفتوحة، أو 'مفيش' -->"
  echo
  echo "## ٤. أسئلة للمراجعة (بالترتيب)"
  echo "1. <!-- سؤال ١ -->"
  echo "2. <!-- سؤال ٢ -->"
  echo
  echo "## ٥. الكود"
  for f in "${FILES[@]}"; do
    [ -f "$f" ] || continue
    echo
    echo "### \`$f\`"
    echo '```'
    redact <"$f" | head -c 60000
    echo '```'
  done
} >"$TMP"

mkdir -p review/requests
mv "$TMP" "$OUT"
echo "تم إنشاء: $OUT"
