import { Form, Share, type Party, type Run } from "./shared";
export default function Host({
  id,
  party: p,
  organizers,
  staff,
  run,
  scan,
}: {
  id: string;
  party?: Party;
  organizers: string[];
  staff: string[];
  run: Run;
  scan: () => void;
}) {
  if (p?.cancelled)
    return <p>Party cancelled. The card and gifts are unchanged.</p>;
  return (
    <details>
      <summary>{p ? "Manage free party" : "Add a free party"}</summary>
      <p>
        Party details are only for invited numbers. Card access is separate.
      </p>
      <Form
        label={p ? "Update and replace passes" : "Create party"}
        save={(f) =>
          run("party", { venue: f.get("venue"), time: f.get("time") })
        }
      >
        <label>
          Venue
          <input required name="venue" defaultValue={p?.venue} />
        </label>
        <label>
          Kampala time
          <input
            required
            type="datetime-local"
            name="time"
            defaultValue={p?.time}
          />
        </label>
      </Form>
      {p && (
        <>
          <Form
            reset
            label="Invite guest"
            save={(f) => run("invite", Object.fromEntries(f))}
          >
            <label>
              Name
              <input required name="name" />
            </label>
            <label>
              Invited number
              <input required name="phone" type="tel" />
            </label>
          </Form>
          <Share id={id} party />
          <Form
            reset
            label="Add invitation organizer"
            save={(f) =>
              run("organizer", { account: f.get("account"), allow: true })
            }
          >
            <label>
              Organizer account ID
              <input required name="account" />
            </label>
            <p>Can invite guests only. Check-in is assigned separately.</p>
          </Form>
          {organizers.map((account) => (
            <Form
              key={account}
              label={"Remove organizer " + account}
              save={() => run("organizer", { account, allow: false })}
            />
          ))}
          {p.guests.map((g) => (
            <details key={g.id}>
              <summary>
                {g.name} ·{" "}
                {g.revoked
                  ? "Revoked"
                  : !g.approved
                    ? "Plus-one request"
                    : g.rsvp}
              </summary>
              {!g.revoked && (
                <>
                  {!g.checked && (
                    <Form
                      label={g.approved ? "Replace pass" : "Approve plus-one"}
                      save={() =>
                        run("manage", {
                          guest: g.id,
                          operation: g.approved ? "reissue" : "approve",
                        })
                      }
                    />
                  )}
                  <Form
                    label="Revoke invitation"
                    save={() =>
                      run("manage", { guest: g.id, operation: "revoke" })
                    }
                  />
                </>
              )}
            </details>
          ))}
          <Form
            reset
            label="Designate check-in staff"
            save={(f) =>
              run("staff", { account: f.get("account"), allow: true })
            }
          >
            <label>
              Peebee account ID
              <input required name="account" />
            </label>
          </Form>
          {staff.map((account) => (
            <Form
              key={account}
              label={"Remove " + account}
              save={() => run("staff", { account, allow: false })}
            />
          ))}
          <button onClick={scan}>Scan invites</button>
          <Form
            label="Cancel party"
            save={async () => {
              if (
                confirm("Cancel all passes? Wishes and gifts stay unchanged.")
              )
                await run("cancel");
            }}
          />
        </>
      )}
    </details>
  );
}
