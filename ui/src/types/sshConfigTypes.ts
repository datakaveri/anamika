export interface SshConfig {
	ssh_host: string;
	ssh_user: string;
	remote_data_dir: string;
	remote_output_dir: string;
}

export interface SshConfigValidationResult {
	isValid: boolean;
	errors: string[];
}

export const validateSshConfig = (config: Partial<SshConfig>): SshConfigValidationResult => {
	const errors: string[] = [];

	if (!config.ssh_host || typeof config.ssh_host !== 'string' || config.ssh_host.trim().length === 0) {
		errors.push('SSH host is required');
	} else if (!/^[\w.-]+$/.test(config.ssh_host.trim())) {
		errors.push('SSH host contains invalid characters');
	}

	if (!config.ssh_user || typeof config.ssh_user !== 'string' || config.ssh_user.trim().length === 0) {
		errors.push('SSH user is required');
	} else if (!/^[\w.-]+$/.test(config.ssh_user.trim())) {
		errors.push('SSH user contains invalid characters');
	}

	if (!config.remote_data_dir || typeof config.remote_data_dir !== 'string' || config.remote_data_dir.trim().length === 0) {
		errors.push('Remote data directory is required');
	} else if (!config.remote_data_dir.trim().startsWith('/')) {
		errors.push('Remote data directory must be an absolute path (start with /)');
	}

	if (!config.remote_output_dir || typeof config.remote_output_dir !== 'string' || config.remote_output_dir.trim().length === 0) {
		errors.push('Remote output directory is required');
	} else if (!config.remote_output_dir.trim().startsWith('/')) {
		errors.push('Remote output directory must be an absolute path (start with /)');
	}

	return {
		isValid: errors.length === 0,
		errors,
	};
};

export const createSshConfigFile = (config: SshConfig): { json: string; arrayBuffer: ArrayBuffer } => {
	const json = JSON.stringify(config, null, 2);
	const encoder = new TextEncoder();
	const arrayBuffer = encoder.encode(json).buffer;
	return { json, arrayBuffer };
};
