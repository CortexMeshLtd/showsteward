Feature: About and support

  @screen @32b/about-and-support @32b/licence-small-print @32b/website-links @32b/support-link @32b/copy-version-details
  Scenario: The page says which ShowSteward this is, and copies it for somebody helping me
    Given ShowSteward is version "2.0.3"
    And ShowSteward was built on "9 December 2026"
    And I signed in to Twitch as "comedymonkey"
    When I open the About and support page
    Then the page says:
      | words                                                                                                                                                                                      |
      | Version 2.0.3 for Windows · built 9 December 2026                                                                                                                                          |
      | Free, and staying free                                                                                                                                                                     |
      | What you put on stream is up to you.                                                                                                                                                       |
      | ShowSteward doesn't check the rights to the music, sounds, pictures, videos or fonts you add. Use things you made, or have permission to use on stream.                                    |
      | PolyForm Strict 1.0.0                                                                                                                                                                      |
      | With extra permissions from Cortex Mesh Ltd: free to use, including on streams that earn money. You can read the code and change it for yourself. Please don't redistribute or rebrand it. |
    And these buttons open:
      | button              | on             | opens                                |
      | Support ShowSteward |                | ko-fi.com/comedymonkey               |
      | What's new          |                | showsteward.com/whats-new            |
      | Open guides         |                | showsteward.com/guides               |
      | Report              |                | showsteward.com/report               |
      | Read the licence    |                | showsteward.com/licence              |
      | Read it             | Privacy policy | showsteward.com/privacy              |
      | Open YouTube        |                | youtube.com/@ShowSteward             |
      | View the source     |                | github.com/CortexMeshLtd/showsteward |
    When I press "Copy version details"
    Then I am told "Version details copied"
    And what I copied has:
      | words                 |
      | ShowSteward 2.0.3     |
      | built 2026-12-09      |
      | Windows               |
      | Electron              |
      | Chromium              |
      | Node                  |
    And what I copied has none of these:
      | words              |
      | comedymonkey       |
      | a folder of my PC  |
      | my name in Windows |
    When I open each of these pages:
      | page               |
      | General            |
      | Appearance         |
      | Hotkeys            |
      | Backups and moving |
      | Diagnostics        |
    Then none of them says "the rights to"
