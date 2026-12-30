import axios from "axios";
import moment from "moment";
import React, {
	useCallback,
	useContext,
	useEffect,
	useId,
	useState,
} from "react";
import { Container } from "reactstrap";
import { toast } from "react-toastify";
import {
	STAFF_ROLE_NAMES,
	STAFF_ROLES,
	staffRoleLabel,
	isStaffRole,
} from "@/shared/staff";
import { personName } from "../../lib/person";
import { GlobalState } from "../../store/Context";
import { Buttons, Loader } from "../../utils";
import { ModalComponents } from "../DefaultHeader";

/** A person as `GET /api/v1/staff` answers. */
interface StaffMember {
	_id: string;
	firstName: string;
	lastName: string;
	email: string;
	telephone: string;
	staffRole: string | null;
	state: "active" | "invited" | "disabled";
	lastVisited: string | null;
	isOwner: boolean;
	isYou: boolean;
}

const ADMINISTRATOR = "administrator";
const EVERYTHING =
	"Everything on this site, including moving money, changing prices and adding or disabling other administrators.";

const STATES = {
	active: { text: "Active", css: "text-success text-succcess2" },
	invited: { text: "Invited, not yet activated", css: "text-muted" },
	disabled: { text: "Disabled", css: "text-danger text-danger2" },
};

/** The answer of an API call, or null after showing why it was refused. */
const useApi = () => {
	const { returnErrors } = useContext(GlobalState);
	return async <T,>(call: () => Promise<{ data: T }>): Promise<T | null> => {
		try {
			return (await call()).data;
		} catch (err: any) {
			returnErrors({
				error: err?.response?.data?.error ?? [
					{ msg: "Something went wrong. Please try again." },
				],
				status: err?.response?.status,
			});
			return null;
		}
	};
};

/** The administrators, or the employees: the same list, form and dialogs, for one kind of person. */
const StaffList = ({ kind }: { kind: "admins" | "employees" }) => {
	const { setStateName } = useContext(GlobalState);
	const admins = kind === "admins";
	const [people, setPeople] = useState<StaffMember[] | null>(null);
	const [failed, setFailed] = useState(false);
	const [adding, setAdding] = useState(false);
	const [changing, setChanging] = useState<StaffMember | null>(null);
	const [switching, setSwitching] = useState<StaffMember | null>(null);

	useEffect(() => {
		setStateName(kind);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [kind]);

	const load = useCallback(async () => {
		try {
			const res = await axios.get("/api/v1/staff");
			setPeople(res.data.data);
			setFailed(false);
		} catch {
			setFailed(true);
		}
	}, []);
	useEffect(() => {
		load();
	}, [load]);

	const shown = people?.filter(person => !person.staffRole === admins);

	return (
		<div className="bg-white aboutScreen">
			<Container className="py-4 py-md-5">
				<p className="col-lg-9">
					{admins
						? `An administrator may do everything: ${EVERYTHING.charAt(0).toLowerCase()}${EVERYTHING.slice(1)}`
						: "An employee sees and does only what their role includes."}
				</p>
				<Buttons
					title={admins ? "add an admin" : "add an employee"}
					css="btn-primary1 text-capitalize py-3 px-4 my-3"
					width="w-auto"
					onClick={() => setAdding(true)}
					style={{ borderRadius: "30px" }}
				/>
				{failed ? (
					<div role="alert" className="py-4">
						<p>The list could not be loaded.</p>
						<Buttons title="try again" width="w-auto" onClick={load} />
					</div>
				) : !shown ? (
					<Loader />
				) : shown.length === 0 ? (
					<p className="py-4">
						Nobody yet. The person you add gets an email with a code to activate
						their account.
					</p>
				) : (
					<StaffTable
						people={shown}
						label={admins ? "Administrators" : "Employees"}
						onRole={setChanging}
						onSwitch={setSwitching}
					/>
				)}
			</Container>
			<AddStaff
				isOpen={adding}
				admins={admins}
				close={() => setAdding(false)}
				done={load}
			/>
			<ChangeRole
				person={changing}
				close={() => setChanging(null)}
				done={load}
			/>
			<SwitchAccess
				person={switching}
				close={() => setSwitching(null)}
				done={load}
			/>
		</div>
	);
};

export default StaffList;

const StaffTable = ({
	people,
	label,
	onRole,
	onSwitch,
}: {
	people: StaffMember[];
	label: string;
	onRole: (person: StaffMember) => void;
	onSwitch: (person: StaffMember) => void;
}) => (
	<div
		className="table-responsive"
		tabIndex={0}
		role="region"
		aria-label={label}
	>
		<table className="table align-middle">
			<thead>
				<tr>
					<th scope="col">Name</th>
					<th scope="col">Contact</th>
					<th scope="col">Role</th>
					<th scope="col">Status</th>
					<th scope="col">Last signed in</th>
					<th scope="col">Action</th>
				</tr>
			</thead>
			<tbody>
				{people.map(person => {
					const name = personName(person);
					return (
						<tr key={person._id}>
							<th scope="row" className="fw-normal">
								{name}
								{person.isOwner && " (owner)"}
								{person.isYou && " (you)"}
							</th>
							<td>
								{person.email}
								<br />
								{person.telephone}
							</td>
							<td>{staffRoleLabel(person.staffRole)}</td>
							<td className={STATES[person.state].css}>
								{STATES[person.state].text}
							</td>
							<td>
								{person.lastVisited
									? moment(person.lastVisited).format("DD/MM/YYYY hh:mm A")
									: "Never"}
							</td>
							<td>
								{person.isOwner || person.isYou ? (
									<span className="text-muted">None</span>
								) : (
									<div className="d-flex gap-2">
										<button
											type="button"
											className="btn btn-outline-primary1 text-nowrap"
											aria-label={`Change role of ${name}`}
											onClick={() => onRole(person)}
										>
											Change role
										</button>
										<button
											type="button"
											className="btn btn-light text-nowrap"
											aria-label={`${person.state === "disabled" ? "Enable" : "Disable"} ${name}`}
											onClick={() => onSwitch(person)}
										>
											{person.state === "disabled" ? "Enable" : "Disable"}
										</button>
									</div>
								)}
							</td>
						</tr>
					);
				})}
			</tbody>
		</table>
	</div>
);

/** A role to choose, with what it means underneath, so nobody has to guess from the name. */
const RoleField = ({
	value,
	onChange,
	withAdministrator,
}: {
	value: string;
	onChange: (role: string) => void;
	withAdministrator?: boolean;
}) => {
	const id = useId();
	return (
		<div className="mb-3">
			<label htmlFor={id}>Role</label>
			<select
				id={id}
				className="form-control form-select py-3"
				value={value}
				aria-describedby={`${id}-about`}
				onChange={e => onChange(e.target.value)}
			>
				{STAFF_ROLE_NAMES.map(role => (
					<option key={role} value={role}>
						{STAFF_ROLES[role].label}
					</option>
				))}
				{withAdministrator && (
					<option value={ADMINISTRATOR}>Administrator</option>
				)}
			</select>
			<p id={`${id}-about`} className="form-text">
				{isStaffRole(value) ? STAFF_ROLES[value].summary : EVERYTHING}
			</p>
		</div>
	);
};

const EMPTY = { firstName: "", lastName: "", email: "", telephone: "" };
const FIELDS = [
	{ name: "firstName", label: "First name", type: "text", max: 60 },
	{ name: "lastName", label: "Last name", type: "text", max: 60 },
	{ name: "email", label: "Email", type: "email", max: 254 },
	{ name: "telephone", label: "Telephone number", type: "tel", max: 11 },
] as const;

const AddStaff = ({
	isOpen,
	admins,
	close,
	done,
}: {
	isOpen: boolean;
	admins: boolean;
	close: () => void;
	done: () => void;
}) => {
	const id = useId();
	const api = useApi();
	const [form, setForm] = useState(EMPTY);
	const [role, setRole] = useState<string>(STAFF_ROLE_NAMES[0]);
	const [loading, setLoading] = useState(false);

	const submit = async (e: React.FormEvent) => {
		e.preventDefault();
		if (loading) return;
		setLoading(true);
		const res = await api(() =>
			axios.post("/api/v1/staff", {
				...form,
				role: admins ? ADMINISTRATOR : role,
			})
		);
		setLoading(false);
		if (!res) return; // the form stays as it was filled in
		toast.success((res as any).msg);
		setForm(EMPTY);
		close();
		done();
	};

	return (
		<ModalComponents
			title={admins ? "Add an admin" : "Add an employee"}
			isOpen={isOpen}
			back={close}
		>
			<form onSubmit={submit}>
				<p>
					{admins && `They will be able to do this: ${EVERYTHING} `}
					They get an email with a code to activate the account, and then their
					password. The email must not belong to a customer account.
				</p>
				{FIELDS.map(field => (
					<div className="mb-3" key={field.name}>
						<label htmlFor={`${id}-${field.name}`}>{field.label}</label>
						<input
							id={`${id}-${field.name}`}
							name={field.name}
							type={field.type}
							className="form-control py-3"
							required
							maxLength={field.max}
							autoComplete="off"
							{...(field.name === "telephone"
								? {
										pattern: "0[0-9]{10}",
										title: "11 digits, starting with 0",
										placeholder: "08012345678",
									}
								: {})}
							value={form[field.name]}
							onChange={e => setForm({ ...form, [field.name]: e.target.value })}
						/>
					</div>
				))}
				{!admins && <RoleField value={role} onChange={setRole} />}
				<Buttons
					type="submit"
					title="create account"
					css="btn-primary1 text-capitalize py-3 my-3"
					loading={loading}
				/>
			</form>
		</ModalComponents>
	);
};

const ChangeRole = ({
	person,
	close,
	done,
}: {
	person: StaffMember | null;
	close: () => void;
	done: () => void;
}) => {
	const api = useApi();
	const [role, setRole] = useState<string>(ADMINISTRATOR);
	const [loading, setLoading] = useState(false);
	const now = person?.staffRole ?? ADMINISTRATOR;
	useEffect(() => {
		if (person) setRole(person.staffRole ?? ADMINISTRATOR);
	}, [person]);

	const save = async () => {
		setLoading(true);
		const res = await api(() =>
			axios.put(`/api/v1/staff/${person?._id}/role`, { role })
		);
		setLoading(false);
		if (!res) return;
		toast.success((res as any).msg);
		close();
		done();
	};

	return (
		<ModalComponents title="Change role" isOpen={Boolean(person)} back={close}>
			<p>
				{personName(person)} is now: {staffRoleLabel(person?.staffRole)}. A new
				role counts from their next click.
			</p>
			<RoleField value={role} onChange={setRole} withAdministrator />
			<Buttons
				title="save role"
				css="btn-primary1 text-capitalize py-3 my-3"
				loading={loading}
				disabled={role === now}
				onClick={save}
			/>
		</ModalComponents>
	);
};

const SwitchAccess = ({
	person,
	close,
	done,
}: {
	person: StaffMember | null;
	close: () => void;
	done: () => void;
}) => {
	const api = useApi();
	const [loading, setLoading] = useState(false);
	const enable = person?.state === "disabled";
	const name = personName(person);

	const save = async () => {
		setLoading(true);
		const res = await api(() =>
			axios.put(`/api/v1/staff/${person?._id}/access`, { active: enable })
		);
		setLoading(false);
		if (!res) return;
		toast.success((res as any).msg);
		close();
		done();
	};

	return (
		<ModalComponents
			title={enable ? "Enable account" : "Disable account"}
			isOpen={Boolean(person)}
			back={close}
		>
			<p>
				{enable
					? `${name} will be able to sign in again, with the same role.`
					: `${name} will be signed out at once and cannot sign in again until you enable the account. The record of what they did is kept.`}
			</p>
			<Buttons
				title={enable ? "enable account" : "disable account"}
				css={`
					${enable ? "btn-primary1" : "btn-danger2"} text-capitalize py-3 my-3
				`}
				loading={loading}
				onClick={save}
			/>
		</ModalComponents>
	);
};
