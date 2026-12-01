#!/bin/sh
# Register sniper as a CopyQ command (global shortcut + item-menu action).
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
script="$script_dir/sniper.js"

command -v copyq >/dev/null 2>&1 || { echo "copyq not found" >&2; exit 1; }
[ -f "$script" ] || { echo "missing $script" >&2; exit 1; }

force=0
if [ "${1:-}" = "--force" ]; then
    force=1
fi

if [ -n "${SNIPER_COPYQ_SESSION:-}" ]; then
    set -- -s "$SNIPER_COPYQ_SESSION" eval --
else
    set -- eval --
fi

copyq "$@" '
var path = str(arguments[1]);
var force = str(arguments[2]) === "1";
var cmds = commands();
var found = false;
var kept = [];
for (var i = 0; i < cmds.length; ++i) {
    if (cmds[i].name === "sniper") {
        found = true;
        if (force)
            continue;
    }
    kept.push(cmds[i]);
}
if (found && !force) {
    print("sniper: already installed (use --force to update)\n");
} else {
    kept.push({
        name: "sniper",
        cmd: "copyq: source(" + JSON.stringify(path) + "); sniper()",
        inMenu: true,
        hideWindow: true
    });
    setCommands(kept);
    print("sniper: installed\n");
}
' "$script" "$force"
