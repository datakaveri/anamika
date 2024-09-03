interface Props {
	values: object;
}

const InputValues = ({ values }: Props) => {
	return <pre>{JSON.stringify(values, null, 2)}</pre>;
};

export default InputValues;
