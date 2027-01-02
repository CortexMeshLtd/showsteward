Feature: Deck buttons my moderators may press

  Background:
    Given ModMina is "Trusted" in my mod view
    And ModMina opened my mod view

  @screen @83/deck-actions-mods-press @modview/buttons-never-for-mods @modview/command-with-something-never-for-mods
  Scenario: Letting moderators press a button, and the ones they never can
    Given the mixer is on
    And my phone's deck has the buttons:
      | button          | its command's step |
      | Skip this alert |                    |
      | Run an ad       |                    |
      | Switch scene    |                    |
      | Mute a sound    |                    |
      | !program        | Run a program      |
      | !web            | Web request        |
      | !lights         | Home Assistant     |
    And I am on the Deck layout page
    When I turn on "Mods can press this" for "Skip this alert"
    Then "Skip this alert" is marked in the preview
    And I can't turn on "Mods can press this" for these:
      | button       | why                                                         |
      | Run an ad    | Ads are never for mods.                                     |
      | Switch scene | OBS is never for mods.                                      |
      | Mute a sound | The mixer is never for mods.                                |
      | !program     | !program has a Run a program step, which is never for mods. |
      | !web         | !web has a web request step, which is never for mods.       |
      | !lights      | !lights has a Home Assistant step, which is never for mods. |

  @core @83/deck-buttons-for-mods @modview/deck-button-refused
  Scenario: Pressing a deck button as a moderator, and the ones I haven't let them press
    Given my phone's deck has the buttons:
      | button          | Mods can press this |
      | Skip this alert | on                  |
      | Pause alerts    | off                 |
      | Run an ad       | on                  |
    And Kettle_Kat's follow alert is playing
    When ModMina presses "Skip this alert" in my mod view
    Then on stream, "Alerts" isn't showing
    And Activity says "ModMina pressed the deck button Skip alert"
    And ModMina can't see "Run an ad" in my mod view
    When something on ModMina's computer sends this anyway:
      | what                | with         |
      | Press a deck button | Pause alerts |
    Then ModMina is told "The streamer hasn't let mods press that button."
    And alerts are playing
    When something on ModMina's computer sends this anyway:
      | what                | with      |
      | Press a deck button | Run an ad |
    Then ModMina is told "Ads are never for mods."
    And no ad runs

  @core @modview/deck-button-changed-meanwhile
  Scenario: A deck button that I change while a moderator looks at it
    Given my phone's deck has the buttons:
      | button          | Mods can press this |
      | Skip this alert | on                  |
      | Run !x          | on                  |
    When I add the step "Run a program" to the command "!x"
    And ModMina presses "Run !x" in my mod view before her page shows it
    Then ModMina is told:
      | words                                                                    |
      | "!x" runs a program on the streamer's computer, which is never for mods. |
    And no program runs
    When my phone's deck gets "Pause alerts" in the place of "Skip this alert"
    And ModMina presses "Skip this alert" in my mod view before her page shows it
    Then ModMina is told "That button has changed. Look at the deck again."
    And alerts are playing

  @screen @83/ask-first-button
  Scenario: A button that asks first asks the moderator too
    Given my phone's deck has the buttons:
      | button    | label      | Mods can press this | Ask before running |
      | Run !boss | Boss fight | on                  | on                 |
    When ModMina presses "Boss fight" in my mod view
    Then ModMina is asked 'Run "Boss fight" now?'
    When ModMina answers "Cancel"
    Then ShowSteward isn't asked to do anything
    When ModMina presses "Boss fight" in my mod view
    And ModMina answers "Run"
    Then ShowSteward is asked to "Press a deck button", with:
      | what   | is         |
      | Button | Boss fight |
