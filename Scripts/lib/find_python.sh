# Sourced by the fetch scripts. Sets PY to the first of python3/python that
# actually runs Python 3: on Windows, python3 on PATH can be the Microsoft
# Store stub, which exists but does not run Python.
find_python() {
  local cand
  for cand in python3 python; do
    if "$cand" -c 'import sys; sys.exit(sys.version_info[0] < 3)' >/dev/null 2>&1; then
      PY="$cand"
      return 0
    fi
  done
  echo "error: Python 3 is required (it parses the JSON)" >&2
  return 1
}
