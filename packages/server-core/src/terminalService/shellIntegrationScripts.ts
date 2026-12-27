/**
 * The shell integration scripts (ADR-0082), written into the server's private
 * shell-integration directory before a terminal uses them. They are fixed
 * text: no part of a script is built from settings, profiles, or extension
 * data, which reach the shell only as `TERMINAY_` environment values that the
 * scripts read as data.
 *
 * Each script follows VS Code's terminal shell integration
 * (src/vs/workbench/contrib/terminal/common/scripts), MIT License,
 * Copyright (c) Microsoft Corporation.
 */

export const SHELL_INTEGRATION_SCRIPTS = Object.freeze({
	/** `terminay.bash` */
	bash: `# Terminay shell integration for bash (ADR-0082). Terminay starts bash with
# --init-file pointing here, so this file loads the user's own startup files
# first and then defines Terminay's command defaults. The approach follows
# VS Code's shellIntegration-bash.sh (MIT License, Copyright (c) Microsoft
# Corporation).

if [ -n "\${__terminay_shell_integration_ran-}" ]; then
	builtin return 0
fi
__terminay_shell_integration_ran=1

# --init-file replaces ~/.bashrc and cannot be combined with -l, so a login
# start is imitated: /etc/profile, then the first of the user's login files.
if [ -n "\${TERMINAY_SHELL_LOGIN-}" ]; then
	builtin unset TERMINAY_SHELL_LOGIN
	if [ -r /etc/profile ]; then
		. /etc/profile
	fi
	if [ -r ~/.bash_profile ]; then
		. ~/.bash_profile
	elif [ -r ~/.bash_login ]; then
		. ~/.bash_login
	elif [ -r ~/.profile ]; then
		. ~/.profile
	fi
else
	if [ -r ~/.bashrc ]; then
		. ~/.bashrc
	fi
fi
builtin unset TERMINAY_SHELL_INTEGRATION

__terminay_command_default_names=()

# Runs a command default: the command found on PATH, never a function or
# alias, with the default's flags before the user's arguments, unless the
# first argument is one of the default's exceptions (ADR-0183).
__terminay_run_command_default() {
	local __terminay_index=$1
	shift
	case $__terminay_index in
	'' | *[!0-9]*) return 127 ;;
	esac
	local __terminay_exception __terminay_pair __terminay_set
	local -a __terminay_exceptions __terminay_pairs __terminay_prefix
	__terminay_prefix=()
	eval "__terminay_pairs=(\\\${__terminay_command_default_env_\${__terminay_index}[@]+\\"\\\${__terminay_command_default_env_\${__terminay_index}[@]}\\"})"
	# A variable the shell already has keeps the user's value (ADR-0242).
	for __terminay_pair in \${__terminay_pairs[@]+"\${__terminay_pairs[@]}"}; do
		eval "__terminay_set=\\\${\${__terminay_pair%%=*}+x}"
		[ -n "$__terminay_set" ] || __terminay_prefix[\${#__terminay_prefix[@]}]=$__terminay_pair
	done
	[ \${#__terminay_prefix[@]} -eq 0 ] || __terminay_prefix=(env "\${__terminay_prefix[@]}")
	eval "__terminay_exceptions=(\\\${__terminay_command_default_except_\${__terminay_index}[@]+\\"\\\${__terminay_command_default_except_\${__terminay_index}[@]}\\"})"
	if [ $# -gt 0 ]; then
		for __terminay_exception in \${__terminay_exceptions[@]+"\${__terminay_exceptions[@]}"}; do
			# test, unlike [[ ]], compares exactly even under nocasematch.
			if [ "$1" = "$__terminay_exception" ] || { [[ $__terminay_exception == --* ]] && [ "\${1:0:\${#__terminay_exception}+1}" = "$__terminay_exception=" ]; }; then
				command \${__terminay_prefix[@]+"\${__terminay_prefix[@]}"} "\${__terminay_command_default_names[$__terminay_index]}" "$@"
				return
			fi
		done
	fi
	eval "set -- \\\${__terminay_command_default_args_\${__terminay_index}[@]+\\"\\\${__terminay_command_default_args_\${__terminay_index}[@]}\\"} \\"\\$@\\""
	command \${__terminay_prefix[@]+"\${__terminay_prefix[@]}"} "\${__terminay_command_default_names[$__terminay_index]}" "$@"
}

# Reads TERMINAY_COMMAND_DEFAULTS: records split by ASCII RS, and in each the
# command, its flags, then its exceptions marked by a leading ASCII GS, split
# by ASCII US. Values are only ever expanded as data; the only text given to
# eval is a checked name and a number.
__terminay_define_command_defaults() {
	local raw="\${TERMINAY_COMMAND_DEFAULTS-}"
	builtin unset TERMINAY_COMMAND_DEFAULTS
	[ -n "$raw" ] || return 0
	local rs=$'\\x1e' us=$'\\x1f' gs=$'\\x1d' fs=$'\\x1c' pattern='^[A-Za-z0-9_][A-Za-z0-9._-]*$'
	local environment_pattern='^[A-Z][A-Z0-9_]*=[^[:cntrl:]]+$' nocase=0
	local exception_pattern='^([A-Za-z0-9][A-Za-z0-9._:-]*|--[A-Za-z0-9][A-Za-z0-9-]*)$'
	local rest="$raw$rs" record fields name arg index valid
	local -a args exceptions pairs
	while [ -n "$rest" ]; do
		record=\${rest%%"$rs"*}
		rest=\${rest#*"$rs"}
		name=\${record%%"$us"*}
		[ "$name" != "$record" ] || continue
		[[ $name =~ $pattern ]] || continue
		fields=\${record#*"$us"}$us
		args=()
		exceptions=()
		pairs=()
		valid=1
		while [ -n "$fields" ]; do
			arg=\${fields%%"$us"*}
			fields=\${fields#*"$us"}
			case $arg in
			"$gs"*)
				arg=\${arg#"$gs"}
				if [[ $arg =~ $exception_pattern ]]; then
					exceptions[\${#exceptions[@]}]=$arg
				else
					valid=0
				fi
				;;
			"$fs"*)
				arg=\${arg#"$fs"}
				# Names are upper case even where the user set nocasematch.
				builtin shopt -q nocasematch && nocase=1 && builtin shopt -u nocasematch
				if [[ $arg =~ $environment_pattern && $arg != TERMINAY_* ]]; then
					pairs[\${#pairs[@]}]=$arg
				else
					valid=0
				fi
				[ "$nocase" = 0 ] || builtin shopt -s nocasematch
				;;
			-*) args[\${#args[@]}]=$arg ;;
			*) valid=0 ;;
			esac
		done
		[ "$valid" = 1 ] && [ $((\${#args[@]} + \${#pairs[@]})) -gt 0 ] || continue
		# The user's own alias or function of that name wins.
		case $(builtin type -t "$name" 2>/dev/null) in
		alias | function | builtin | keyword) continue ;;
		esac
		index=\${#__terminay_command_default_names[@]}
		__terminay_command_default_names[$index]=$name
		eval "__terminay_command_default_args_\${index}=(\\\${args[@]+\\"\\\${args[@]}\\"})"
		eval "__terminay_command_default_env_\${index}=(\\\${pairs[@]+\\"\\\${pairs[@]}\\"})"
		eval "__terminay_command_default_except_\${index}=(\\\${exceptions[@]+\\"\\\${exceptions[@]}\\"})"
		eval "$name() { __terminay_run_command_default $index \\"\\$@\\"; }" 2>/dev/null
	done
	return 0
}
__terminay_define_command_defaults
builtin unset -f __terminay_define_command_defaults
`,
	/** `terminay.fish` */
	fish: `# Terminay shell integration for fish (ADR-0082). Terminay starts fish with
# --init-command sourcing this file, which fish runs after the user's own
# configuration. The approach follows VS Code's shellIntegration.fish (MIT
# License, Copyright (c) Microsoft Corporation).

if set -q __terminay_shell_integration_ran
    return
end
set -g __terminay_shell_integration_ran 1
set -e TERMINAY_SHELL_INTEGRATION

# Runs a command default: the command found on PATH, never a function, with
# the default's flags before the user's arguments, unless the first argument
# is one of the default's exceptions (ADR-0183).
function __terminay_run_command_default
    set -l index $argv[1]
    string match -qr '^[0-9]+$' -- "$index"; or return 127
    set -l name $__terminay_command_default_names[(math $index + 1)]
    set -l defaults __terminay_command_default_args_$index
    set -l exceptions __terminay_command_default_except_$index
    set -l flags $$defaults
    set -l pairs __terminay_command_default_env_$index
    set -l prefix
    # A variable the shell already has keeps the user's value (ADR-0242).
    for pair in $$pairs
        set -q (string split -m 1 -- = "$pair")[1]; or set -a prefix $pair
    end
    set -q prefix[1]; and set -p prefix env
    if set -q argv[2]
        for exception in $$exceptions
            if test "$argv[2]" = "$exception"
                set flags
                break
            end
            if string match -q -- '--*' "$exception"; and string match -q -- "$exception=*" "$argv[2]"
                set flags
                break
            end
        end
    end
    # One list: fish refuses a command that begins with an empty variable.
    set -l line $prefix $name $flags $argv[2..-1]
    command $line
end

# Reads TERMINAY_COMMAND_DEFAULTS: records split by ASCII RS, and in each the
# command, its flags, then its exceptions marked by a leading ASCII GS, split
# by ASCII US. Values are only ever used as data.
function __terminay_define_command_defaults
    set -l raw "$TERMINAY_COMMAND_DEFAULTS"
    set -e TERMINAY_COMMAND_DEFAULTS
    test -n "$raw"; or return 0
    set -g __terminay_command_default_names
    for record in (string split -- \\x1e "$raw")
        set -l fields (string split -- \\x1f "$record")
        set -q fields[2]; or continue
        set -l name $fields[1]
        string match -qr '^[A-Za-z0-9_][A-Za-z0-9._-]*$' -- "$name"; or continue
        set -l valid 1
        set -l defaults
        set -l exceptions
        set -l pairs
        for arg in $fields[2..-1]
            if string match -q -- \\x1d'*' "$arg"
                # \\z, not $, so a trailing newline is not read as the end.
                if string match -qr '^\\x1d([A-Za-z0-9][A-Za-z0-9._:-]*|--[A-Za-z0-9][A-Za-z0-9-]*)\\z' -- "$arg"
                    set -a exceptions (string sub -s 2 -- "$arg")
                else
                    set valid 0
                end
            else if string match -q -- \\x1c'*' "$arg"
                if string match -qr '^\\x1c(?!TERMINAY_)[A-Z][A-Z0-9_]*=.+\\z' -- "$arg"
                    set -a pairs (string sub -s 2 -- "$arg")
                else
                    set valid 0
                end
            else if string match -q -- '-*' "$arg"
                set -a defaults $arg
            else
                set valid 0
            end
        end
        test $valid = 1; or continue
        set -q defaults[1]; or set -q pairs[1]; or continue
        # The user's own function of that name wins.
        functions -q -- $name; and continue
        contains -- $name (builtin --names); and continue
        set -l index (count $__terminay_command_default_names)
        set -ga __terminay_command_default_names $name
        set -g __terminay_command_default_args_$index $defaults
        set -g __terminay_command_default_except_$index $exceptions
        set -g __terminay_command_default_env_$index $pairs
        function $name --inherit-variable index
            __terminay_run_command_default $index $argv
        end
    end
end
__terminay_define_command_defaults
functions -e __terminay_define_command_defaults
`,
	/** `terminay.ps1` */
	powershell: `# Terminay shell integration for PowerShell (ADR-0082). Terminay starts
# PowerShell with -NoExit -Command dot-sourcing this file, which runs after the
# user's profiles. The approach follows VS Code's shellIntegration.ps1 (MIT
# License, Copyright (c) Microsoft Corporation).

if ((Test-Path variable:global:__TerminayShellIntegration) -or
	$ExecutionContext.SessionState.LanguageMode -ne 'FullLanguage') {
	return
}
$Global:__TerminayShellIntegration = $true
$__terminayRaw = $env:TERMINAY_COMMAND_DEFAULTS
Remove-Item -Path Env:TERMINAY_COMMAND_DEFAULTS, Env:TERMINAY_SHELL_INTEGRATION -ErrorAction SilentlyContinue

# Reads the command defaults: records split by ASCII RS, and in each the
# command, its flags, then its exceptions marked by a leading ASCII GS, split
# by ASCII US. Each becomes a function that runs the application found on
# PATH, never an alias or function, with the default's flags before the
# user's arguments unless the first argument is one of the exceptions
# (ADR-0183). Values are only used as data.
if ($__terminayRaw) {
	foreach ($__terminayRecord in $__terminayRaw.Split([char]0x1e)) {
		$__terminayFields = $__terminayRecord.Split([char]0x1f)
		if ($__terminayFields.Count -lt 2) { continue }
		$__terminayName = $__terminayFields[0]
		if ($__terminayName -cnotmatch '^[A-Za-z0-9_][A-Za-z0-9._-]*$') { continue }
		$__terminayRest = @($__terminayFields[1..($__terminayFields.Count - 1)])
		$__terminayMark = [string][char]0x1d
		$__terminayEnvMark = [string][char]0x1c
		$__terminayEnvironment = @($__terminayRest | Where-Object { $_.StartsWith($__terminayEnvMark, [StringComparison]::Ordinal) } | ForEach-Object { $_.Substring(1) })
		$__terminayDefaults = @($__terminayRest | Where-Object { -not $_.StartsWith($__terminayMark, [StringComparison]::Ordinal) -and -not $_.StartsWith($__terminayEnvMark, [StringComparison]::Ordinal) })
		$__terminayExceptions = @($__terminayRest | Where-Object { $_.StartsWith($__terminayMark, [StringComparison]::Ordinal) } | ForEach-Object { $_.Substring(1) })
		if ($__terminayDefaults.Count -eq 0 -and $__terminayEnvironment.Count -eq 0) { continue }
		if (@($__terminayEnvironment | Where-Object { $_ -cnotmatch '^(?!TERMINAY_)[A-Z][A-Z0-9_]*=.+\\z' }).Count -gt 0) { continue }
		if (@($__terminayDefaults | Where-Object { -not $_.StartsWith('-') }).Count -gt 0) { continue }
		if (@($__terminayExceptions | Where-Object { $_ -cnotmatch '^([A-Za-z0-9][A-Za-z0-9._:-]*|--[A-Za-z0-9][A-Za-z0-9-]*)\\z' }).Count -gt 0) { continue }
		# The user's own alias or function of that name wins.
		if (Get-Command -Name $__terminayName -CommandType Alias, Function, Cmdlet -ErrorAction SilentlyContinue) { continue }
		$__terminayFunction = & {
			param($Name, $Defaults, $Exceptions, $Environment)
			{
				$application = Get-Command -Name $Name -CommandType Application, ExternalScript -ErrorAction Stop |
					Select-Object -First 1
				$flags = $Defaults
				if ($args.Count -gt 0) {
					$first = [string]$args[0]
					foreach ($exception in $Exceptions) {
						if ($first -ceq $exception -or ($exception.StartsWith('--', [StringComparison]::Ordinal) -and $first.StartsWith("$exception=", [StringComparison]::Ordinal))) {
							$flags = @()
							break
						}
					}
				}
				# A variable the shell already has keeps the user's value
				# (ADR-0242); those added here are removed however the run ends.
				$added = @()
				try {
					foreach ($pair in $Environment) {
						$variable, $value = $pair.Split([char]'=', 2)
						if (-not (Test-Path -LiteralPath "Env:$variable")) {
							Set-Item -LiteralPath "Env:$variable" -Value $value
							$added += $variable
						}
					}
					# Pipeline input stays in $input until passed on. Piping when
					# there is none would take the console from the application.
					if ($MyInvocation.ExpectingInput) {
						$input | & $application @flags @args
					} else {
						& $application @flags @args
					}
				} finally {
					foreach ($variable in $added) {
						Remove-Item -LiteralPath "Env:$variable" -ErrorAction SilentlyContinue
					}
				}
			}.GetNewClosure()
		} $__terminayName $__terminayDefaults $__terminayExceptions $__terminayEnvironment
		Set-Item -Path "Function:global:$__terminayName" -Value $__terminayFunction
	}
}
Remove-Variable -Name __terminayRaw, __terminayRecord, __terminayFields, __terminayName, __terminayRest, __terminayMark, __terminayEnvMark, __terminayEnvironment, __terminayDefaults, __terminayExceptions, __terminayFunction -ErrorAction SilentlyContinue
`,
	/** `zsh/.zshenv` */
	zshEnv: `# Terminay shell integration for zsh (ADR-0082). Terminay starts zsh with
# ZDOTDIR pointing at this directory. Each file here sources the user's file of
# the same name first, with ZDOTDIR set to the user's directory while it runs,
# so zsh reads every startup file in its normal order. The approach follows
# VS Code's shellIntegration-*.zsh (MIT License, Copyright (c) Microsoft
# Corporation).

if [[ -z \${__terminay_zdotdir-} ]]; then
	__terminay_zdotdir=$ZDOTDIR
	if (( \${+TERMINAY_USER_ZDOTDIR} )); then
		__terminay_user_zdotdir=$TERMINAY_USER_ZDOTDIR
		__terminay_user_zdotdir_given=1
	else
		__terminay_user_zdotdir=$HOME
		__terminay_user_zdotdir_given=0
	fi
	builtin unset TERMINAY_USER_ZDOTDIR
fi
if [[ $__terminay_user_zdotdir != $__terminay_zdotdir && -f $__terminay_user_zdotdir/.zshenv ]]; then
	ZDOTDIR=$__terminay_user_zdotdir
	builtin source "$__terminay_user_zdotdir/.zshenv"
	__terminay_user_zdotdir=\${ZDOTDIR:-$HOME}
	ZDOTDIR=$__terminay_zdotdir
fi
`,
	/** `zsh/.zprofile` */
	zshProfile: `# Terminay shell integration for zsh: the user's .zprofile (ADR-0082).
if [[ $__terminay_user_zdotdir != $__terminay_zdotdir && -f $__terminay_user_zdotdir/.zprofile ]]; then
	ZDOTDIR=$__terminay_user_zdotdir
	builtin source "$__terminay_user_zdotdir/.zprofile"
	__terminay_user_zdotdir=\${ZDOTDIR:-$HOME}
	ZDOTDIR=$__terminay_zdotdir
fi
`,
	/** `zsh/.zshrc` */
	zshRc: `# Terminay shell integration for zsh: the user's .zshrc, then Terminay's
# command defaults (ADR-0082).

# A system zshrc that names its history file after ZDOTDIR saw this directory.
if [[ \${HISTFILE-} == $__terminay_zdotdir/.zsh_history ]]; then
	HISTFILE=$__terminay_user_zdotdir/.zsh_history
fi
if [[ $__terminay_user_zdotdir != $__terminay_zdotdir && -f $__terminay_user_zdotdir/.zshrc ]]; then
	ZDOTDIR=$__terminay_user_zdotdir
	builtin source "$__terminay_user_zdotdir/.zshrc"
	__terminay_user_zdotdir=\${ZDOTDIR:-$HOME}
	ZDOTDIR=$__terminay_zdotdir
fi

typeset -ga __terminay_command_default_names

# Runs a command default: the command found on PATH, never a function or
# alias, with the default's flags before the user's arguments, unless the
# first argument is one of the default's exceptions (ADR-0183).
__terminay_run_command_default() {
	builtin emulate -L zsh
	local index=$1
	shift
	[[ $index == <-> ]] || return 127
	local -a defaults exceptions pairs prefix
	local exception pair
	defaults=("\${(@P)\${:-__terminay_command_default_args_$index}}")
	exceptions=("\${(@P)\${:-__terminay_command_default_except_$index}}")
	pairs=("\${(@P)\${:-__terminay_command_default_env_$index}}")
	# A variable the shell already has keeps the user's value (ADR-0242).
	for pair in "\${pairs[@]}"; do
		[[ -z $pair ]] || (( \${+parameters[\${pair%%=*}]} )) || prefix+=("$pair")
	done
	(( \${#prefix} )) && prefix=(env "\${prefix[@]}")
	if (( $# )); then
		for exception in "\${exceptions[@]}"; do
			if [[ $1 == "$exception" || ( $exception == --* && $1 == "$exception="* ) ]]; then
				defaults=()
				break
			fi
		done
	fi
	command "\${prefix[@]}" "\${__terminay_command_default_names[index + 1]}" "\${defaults[@]}" "$@"
}

# Reads TERMINAY_COMMAND_DEFAULTS: records split by ASCII RS, and in each the
# command, its flags, then its exceptions marked by a leading ASCII GS, split
# by ASCII US. Values are only ever used as data.
() {
	builtin emulate -L zsh
	local raw=\${TERMINAY_COMMAND_DEFAULTS-}
	builtin unset TERMINAY_COMMAND_DEFAULTS
	[[ -n $raw ]] || return 0
	local rs=$'\\x1e' us=$'\\x1f' gs=$'\\x1d' fs=$'\\x1c' record name arg
	local -a fields args exceptions pairs
	local -i index
	for record in "\${(@ps:$rs:)raw}"; do
		fields=("\${(@ps:$us:)record}")
		(( \${#fields} > 1 )) || continue
		name=$fields[1]
		[[ $name =~ '^[A-Za-z0-9_][A-Za-z0-9._-]*$' ]] || continue
		args=()
		exceptions=()
		pairs=()
		for arg in "\${(@)fields[2,-1]}"; do
			if [[ $arg == \${gs}* ]]; then
				arg=\${arg#$gs}
				[[ $arg =~ '^([A-Za-z0-9][A-Za-z0-9._:-]*|--[A-Za-z0-9][A-Za-z0-9-]*)$' ]] || continue 2
				exceptions+=("$arg")
			elif [[ $arg == \${fs}* ]]; then
				arg=\${arg#$fs}
				[[ $arg =~ '^[A-Z][A-Z0-9_]*=[^[:cntrl:]]+$' && $arg != TERMINAY_* ]] || continue 2
				pairs+=("$arg")
			elif [[ $arg == -* ]]; then
				args+=("$arg")
			else
				continue 2
			fi
		done
		(( \${#args} + \${#pairs} )) || continue
		# The user's own alias or function of that name wins.
		(( \${+aliases[$name]} || \${+functions[$name]} || \${+builtins[$name]} )) && continue
		index=\${#__terminay_command_default_names}
		__terminay_command_default_names+=("$name")
		typeset -ga "__terminay_command_default_args_$index"
		set -A "__terminay_command_default_args_$index" "\${(@)args}"
		typeset -ga "__terminay_command_default_except_$index"
		set -A "__terminay_command_default_except_$index" "\${(@)exceptions}"
		typeset -ga "__terminay_command_default_env_$index"
		set -A "__terminay_command_default_env_$index" "\${(@)pairs}"
		functions[$name]="__terminay_run_command_default $index \\"\\$@\\""
	done
}

if [[ ! -o login ]]; then
	builtin source "$__terminay_zdotdir/finish.zsh"
fi
`,
	/** `zsh/.zlogin` */
	zshLogin: `# Terminay shell integration for zsh: the user's .zlogin (ADR-0082).
if [[ $__terminay_user_zdotdir != $__terminay_zdotdir && -f $__terminay_user_zdotdir/.zlogin ]]; then
	ZDOTDIR=$__terminay_user_zdotdir
	builtin source "$__terminay_user_zdotdir/.zlogin"
	__terminay_user_zdotdir=\${ZDOTDIR:-$HOME}
	ZDOTDIR=$__terminay_zdotdir
fi
builtin source "$__terminay_zdotdir/finish.zsh"
`,
	/** `zsh/finish.zsh` */
	zshFinish: `# Terminay shell integration for zsh: hand ZDOTDIR back to the user once
# startup is over, so a nested zsh reads the user's files directly (ADR-0082).
if [[ $__terminay_user_zdotdir_given == 1 || $__terminay_user_zdotdir != $HOME ]]; then
	ZDOTDIR=$__terminay_user_zdotdir
else
	builtin unset ZDOTDIR
fi
builtin unset __terminay_zdotdir __terminay_user_zdotdir __terminay_user_zdotdir_given TERMINAY_SHELL_INTEGRATION
`,
});
