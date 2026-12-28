## MODIFIED Requirements

### Requirement: The bot image is built locally

Every bot SHALL run from one image, `terminay-bot:local`. The server SHALL build it on its own machine from a Dockerfile that ships with Terminay, and SHALL NEVER pull a prebuilt bot image.

The image SHALL contain:

- a desktop served over password-protected VNC;
- a browser;
- common developer tools;
- the `docker` command line;
- the Terminay session launcher and home-volume helper;
- the pinned native CLI of every contributed bot agent supported by the server native-driver contract.

The desktop SHALL open Chromium automatically on its own display when it starts, as the unprivileged `bot` user with the browser sandbox enabled. The browser SHALL be owned by the desktop lifecycle, independently of agent sessions and tool commands. A new browser profile SHALL open a blank page without first-run prompts.

On Linux, the image's `bot` user SHALL have the user and group ids of the server account.

The image SHALL carry a fingerprint of its inputs: the browser seccomp profile, the Dockerfile, its `.dockerignore`, the build-context files its COPY and ADD instructions read (contents and executable bit), the agent installs, and the `bot` user and group ids. Other files beside the Dockerfile SHALL NOT change the fingerprint. A COPY or ADD source the server cannot resolve to literal context paths SHALL fail the image plan rather than be left out of the fingerprint. Build progress and the build log SHALL be shown. A failed build SHALL keep the previous image and SHALL show the step that failed. When a bot needs the image after a failed build and the kept image has the current fingerprint, including when the build fails while the bot waits for it, the server SHALL use that image and SHALL leave the build failure shown. It SHALL build when there is no image or the kept image has another fingerprint.

#### Scenario: First start

- **WHEN** a user starts the first bot on a machine that has no bot image
- **THEN** the image is built from the shipped Dockerfile with progress shown, and then the bot's container starts

#### Scenario: New agent installed

- **WHEN** an extension that contributes a bot agent is installed
- **THEN** the image is shown as out of date, and that agent is shown as not installed in the bot image until a rebuild completes

#### Scenario: Build fails

- **WHEN** an image rebuild fails while installing a bot agent's native CLI
- **THEN** the previous image is kept and the build log shows the failing step

#### Scenario: Files the image is not built from

- **WHEN** a file beside the Dockerfile that no COPY or ADD instruction reads changes
- **THEN** the image fingerprint is unchanged and no container becomes out of date

#### Scenario: Unreadable copy source

- **WHEN** the Dockerfile copies a glob, an absolute path, a path outside the context, or uses the JSON or heredoc form
- **THEN** the image plan fails and no image is built from it

#### Scenario: Start after a failed rebuild

- **WHEN** a rebuild of a current image fails and a stopped bot then starts
- **THEN** the bot starts on the kept image without another build, and the image still shows its build failure

#### Scenario: Rebuild fails while a bot waits for it

- **WHEN** a bot starts during a rebuild of a current image and that rebuild fails
- **THEN** the bot starts on the kept image

#### Scenario: Kept image is not current after a failed build

- **WHEN** a build fails and the engine holds no image, or one with another fingerprint, and a bot then starts
- **THEN** the image is built again, and the start fails if that build fails
