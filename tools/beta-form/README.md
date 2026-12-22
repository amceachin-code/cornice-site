# The beta request form's mail script

`Code.gs` is a Google Apps Script web app. The form on getcornice.com posts to it, and it emails the request to support@getcornice.com with Reply-To set to the person asking.

## Publish it (once)

Signed in to the Google Workspace account that should send the mail:

1. Open https://script.google.com and start a **New project**. Name it "Cornice beta form".
2. Replace the contents of `Code.gs` with this folder's `Code.gs`, and save.
3. **Deploy > New deployment**. Type: **Web app**. Execute as: **Me**. Who has access: **Anyone**.
4. Approve the permission it asks for (sending email as you).
5. In the editor, choose `doGet` in the function menu and press **Run** once. Until this was done, the public address answered "403, You need access" although the settings were right.
6. Copy the web app address and put it in the `action` of `#beta-form` in `index.html`. It must look like `https://script.google.com/macros/s/.../exec`. An address with `/a/macros/yourdomain/` in it asks visitors to sign in; replace that part with `/macros/`.

Opening that address in a private window should show `{"ok":true,"service":"Cornice beta form"}`. A sign-in page instead means "Who has access" is not "Anyone". If that choice is missing, your Workspace admin settings block it.

While `action` is empty, the page's beta buttons are plain mail links.

## Change it later

Editing the code is not enough. Use **Deploy > Manage deployments > edit > Version: New version**, which keeps the same address. A *New deployment* makes a new address.

## Check the mail arrives

Send one request from the live form. If support@getcornice.com is an alias or a group that includes the account running the script, Gmail may treat the message as one you sent yourself and leave it out of the inbox. If so, look in All Mail, then add a filter or publish the script from another account.

## When a request arrives

- **Apple:** add the address to the external TestFlight group in App Store Connect, which emails the invite.
- **Android:** add it to the tester list in Play Console, then reply with the opt-in link.

## Limits

Anyone can post to the script, but it only ever emails support@getcornice.com. It drops requests that fill in the hidden `extra` field and stops after 50 emails in a day (UTC). Past that, the form asks people to write instead. Apps Script does not show the sender's address, so there is no limit per person.
