import { Banner } from '@terminay/design-system';

export function FileAuthorityUnavailableState({
	feature,
}: Readonly<{ feature: 'File viewer' | 'Folder viewer' }>) {
	return (
		<Banner
			role="alert"
			title={`${feature} is unavailable for the selected server project.`}
			detail="Reconnect to the selected server and retry."
		/>
	);
}
