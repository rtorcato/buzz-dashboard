import { cn } from 'cn'
import { Hexagon, Webhook } from 'lucide-react'
import { platformLogo, platformName } from '@/lib/platforms'

// One logo map for every view that names a platform (#208): the picker, the
// Sources table and, later, the hub views. Marks are bundled in
// public/platform-logos (Simple Icons, CC0; LobeHub Icons, MIT), never
// hotlinked. A platform without a mark gets a webhook glyph; Buzz a hexagon.

/** The platform's mark, or its glyph when it has none. */
export function PlatformLogo({ platform, className }: { platform: string; className?: string }) {
	const logo = platformLogo(platform)
	if (logo) {
		return (
			// biome-ignore lint/performance/noImgElement: a 24px local SVG; next/image adds nothing
			<img
				src={logo.src}
				alt=""
				width={16}
				height={16}
				loading="lazy"
				className={cn('size-4 shrink-0', logo.invert && 'invert', className)}
			/>
		)
	}
	const Glyph = platform === 'buzz' ? Hexagon : Webhook
	return <Glyph aria-hidden className={cn('size-4 shrink-0', className)} />
}

/** The pill used wherever an agent or event names where it runs. */
export function SourceBadge({ platform, className }: { platform: string; className?: string }) {
	return (
		<span
			className={cn(
				'inline-flex items-center gap-1.5 rounded-md border bg-muted px-1.5 py-0.5 text-xs font-medium',
				className
			)}
		>
			<PlatformLogo platform={platform} className="size-3.5" />
			{platformName(platform)}
		</span>
	)
}
