# Mac to workshop PC

**File → Workshop inbox** sends an editable snapshot to a folder both computers can access. The recipient can pick it up later. LaserTool does not start a network service or connect to a laser for this.

## Set up once

1. Install LaserTool 0.29.0-alpha.2 or a compatible later build on both computers. Choose the same post processor and work area on both. For the Falcon, select GRBL on each computer.
2. Use a dedicated folder available to both accounts. For example, share a folder named LaserJobs on the Windows PC, then use Finder → Go → Connect to Server on the Mac and enter `smb://WORKSHOP-PC/LaserJobs` with the actual PC name. Use the operating system to sign in. A synced folder or USB drive works too.
3. On each machine, go to **File → Workshop inbox → Choose folder**. Select the local Windows folder on the PC and the corresponding mounted or synced folder on the Mac. The two paths can differ. The app remembers the selection locally. **Forget folder** leaves the jobs intact.

## Send and receive

On the Mac, prepare the study and build Preview. Open the inbox, enter a title and optional note about material, orientation and revision, then choose **Send to workshop**. Each send creates a new .ltjob containing artwork sources, current layout, layer operations, process variants and any embedded image. Save your Mac study separately. A draft can be sent if planning is incomplete. Sending confirms a write to the selected folder. For synced folders, allow time for synchronization.

On Windows, disconnect USB before opening the inbox. Click **Refresh**, select the job and choose **Review selected job**. Compare the short identifier with the Mac, read the note, check layers and confirm the local field, stock and placement. LaserTool checks the package digest and replans locally. The source machine profile is compared with the local profile, never installed. A missing, invalid or different plan or different profile turns off every layer and raster in the opened copy. Review and re-enable deliberately. Even matching plans cannot verify physical machine settings, work offsets or material.

**Open editable copy** opens a new unsaved local study. Review the rebuilt Preview and use the normal local controls at the machine. A checked **Mark opened** writes an optional .opened receipt. Refresh the Mac inbox to see it. The receipt only indicates pickup, even for a draft. It does not record a run, completion or success.

## Limits

Only use a trusted shared folder. Anyone with access can read the designs or replace a file and its checksum. The digest catches incomplete or changed copies and does not prove sender identity. Jobs are never automatically opened, executed or deleted. Keep filenames unchanged. Each package is limited to 24 MiB. The inbox lists the latest 100 by sender timestamp. Archive older files and matching receipts outside the folder. Profiles, controller credentials, camera calibration and local preferences stay on their respective computers. Handoff does not add USB support for operations that previously required file export.

## From headless MCP

With a workspace configured, preview the current study and call **create_handoff** with the latest revision, planId, title and optional note. The package is written directly into that workspace. Use a dedicated shared workspace for delivery, or copy the generated .ltjob unchanged to the workshop folder. Only the local desktop operator can pick up the job. The MCP client attached to a running desktop has no file actions.
