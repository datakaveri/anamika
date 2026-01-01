import React from 'react';
import {
	Box,
	TextField,
	Typography,
	Paper,
} from '@mui/material';
import type { SshConfig } from '@/types/sshConfigTypes';
import './SshConfigForm.scss';

interface SshConfigFormProps {
	config: Partial<SshConfig>;
	onChange: (field: keyof SshConfig, value: string) => void;
}

const SshConfigForm: React.FC<SshConfigFormProps> = ({ config, onChange }) => {
	return (
		<Box className="ssh-config-form">
			<Typography variant="subtitle1" className="ssh-config-form__title">
				SSH Configuration
			</Typography>
			<Typography variant="body2" color="text.secondary" className="ssh-config-form__description">
				Configure SSH connection details for remote server access
			</Typography>

			<Paper elevation={1} className="ssh-config-form__paper">
				<Box className="ssh-config-form__fields">
					<TextField
						fullWidth
						label="SSH Host"
						value={config.ssh_host || ''}
						onChange={(e) => onChange('ssh_host', e.target.value)}
						required
						margin="normal"
						placeholder="e.g., 57.159.26.222"
						helperText="IP address or hostname of the remote server"
					/>

					<TextField
						fullWidth
						label="SSH User"
						value={config.ssh_user || ''}
						onChange={(e) => onChange('ssh_user', e.target.value)}
						required
						margin="normal"
						placeholder="e.g., Anonadmin"
						helperText="Username for SSH authentication"
					/>

					<TextField
						fullWidth
						label="Remote Data Directory"
						value={config.remote_data_dir || ''}
						onChange={(e) => onChange('remote_data_dir', e.target.value)}
						required
						margin="normal"
						placeholder="e.g., /home/Anonadmin/TEE/"
						helperText="Absolute path to the remote directory for data files"
					/>

					<TextField
						fullWidth
						label="Remote Output Directory"
						value={config.remote_output_dir || ''}
						onChange={(e) => onChange('remote_output_dir', e.target.value)}
						required
						margin="normal"
						placeholder="e.g., /home/Anonadmin/TEE/Output"
						helperText="Absolute path to the remote directory for output files"
					/>
				</Box>
			</Paper>
		</Box>
	);
};

export default SshConfigForm;
