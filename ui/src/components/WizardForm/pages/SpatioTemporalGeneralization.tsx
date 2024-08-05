import { TextField } from "mui-rff";
import { FormValuesContext } from "..";
import { useContext } from "react";

const SpatioTemporalGeneralization = () => {
	const values = useContext(FormValuesContext);

	return (
		<div className="formComponent">
			<div className="kMuiInputContainer">
				<TextField
					required={true}
					label="Epsilon Value [0.001-100]"
					className="finalFormInput"
					name={`${values.data_type}.differential_privacy.dp_epsilon_step`}
					type="number"
				/>
			</div>
		</div>
	);
};

export default SpatioTemporalGeneralization;
