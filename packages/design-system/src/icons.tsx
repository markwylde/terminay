import type { LucideIcon } from 'lucide-react';
import type { CSSProperties } from 'react';

/** How far a glyph's ink starts inside its 20px box, in pixels. Others start at 1. */
const INK: Record<string, number> = {
	Plus: 3.4,
	Search: 1.8,
	X: 4.2,
	ChevronLeft: 6.7,
	ChevronRight: 6.7,
	ChevronDown: 4.2,
	Ellipsis: 2.5,
	Check: 2.6,
	File: 2.6,
	FileText: 2.6,
	FileDown: 2.6,
	SquareTerminal: 1.8,
	Workflow: 1.8,
	Folder: 0.9,
	Bot: 0.9,
	Trash2: 1.8,
	Pencil: 0.9,
	GitBranch: 1.8,
	Copy: 0.9,
};

/** An icon whose ink, not its box, meets the ruler (rule 3). */
export function Icon({ of: Glyph, className }: { of: LucideIcon; className?: string }) {
	const name = (Glyph as { displayName?: string }).displayName ?? '';
	return (
		<Glyph
			aria-hidden="true"
			className={`tds-icon${className ? ` ${className}` : ''}`}
			style={{ '--tds-ink': INK[name] ?? 1 } as CSSProperties}
		/>
	);
}

export type { LucideIcon };
