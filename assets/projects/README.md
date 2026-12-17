# Project icons

Use the project slug as the filename. Projects without an image show initials.

The refresh checks verified GitHub repositories for square project icons and
logos. It falls back to a GitHub avatar only when the account represents one
tracked project. Large images are resized with macOS sips or ImageMagick
convert on Linux.

The refresh records the source and file hash in data/managed-icons.json.
Replacing an image by hand protects it from automatic updates. The last
good image stays in place if verification or download fails.
