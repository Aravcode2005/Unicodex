# Shared by every reproduce/*.sh script. Sourced, not run.
set -euo pipefail
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
REPRO=$ROOT/reproduce
OUT=${OUT:-$ROOT/out}
# shellcheck source=versions.env
. "$REPRO/versions.env"

say() { printf '\n==> %s\n' "$*"; }
die() { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

# fetch REPO REV DIR: clone once, then check out exactly REV
fetch() {
	[ -d "$3/.git" ] || git clone -q "$1" "$3"
	git -C "$3" cat-file -e "$2^{commit}" 2>/dev/null || git -C "$3" fetch -q origin
	git -C "$3" checkout -q --detach "$2"
	git -C "$3" reset -q --hard "$2"
	git -C "$3" clean -qfdx
}

# apply_patches DIR PATCHDIR: git am the series with a neutral identity
apply_patches() {
	git -C "$1" -c user.name=reproduce -c user.email=reproduce@localhost \
		am -q --committer-date-is-author-date "$2"/*.patch
}

# check_sha FILE SHA256
check_sha() {
	local got; got=$(sha256sum "$1" | cut -d' ' -f1)
	[ "$got" = "$2" ] || die "$1: sha256 $got, expected $2"
	echo "    sha256 OK: $(basename "$1")"
}

need() { for c in "$@"; do command -v "$c" >/dev/null || die "missing tool: $c"; done; }
