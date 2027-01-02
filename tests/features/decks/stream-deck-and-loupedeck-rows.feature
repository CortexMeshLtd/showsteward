Feature: My Stream Deck and Loupedeck on the Decks page

  @screen @9n/hardware-deck-rows
  Scenario: Neither has ever been connected
    Given my Stream Deck and my Loupedeck have never been connected
    When I open the Decks page
    Then in the Studio's menu, "Decks" is under "Connections" and after "Integrations"
    And these say:
      | what               | says                                                                                                |
      | Elgato Stream Deck | Not connected                                                                                       |
      | Elgato Stream Deck | Keys, and dials on a Stream Deck +. The ShowSteward plugin connects by itself once it is installed. |
      | Loupedeck          | Not connected                                                                                       |
      | Loupedeck          | The ShowSteward plugin connects by itself once it is installed.                                     |
    And I can press "Get the plugin" on "Elgato Stream Deck"
    And I can press "Get the plugin" on "Loupedeck"

  @screen @decks/get-the-plugin
  Scenario Outline: Getting the plugin
    Given this ShowSteward is "<copy>"
    And I am on the Decks page
    When I press "Get the plugin" on "<for>"
    Then I am told "<words>"
    And my browser gets "<gets>"

    Examples:
      | copy                | for                | words                                        | gets                                |
      | an installed copy   | Elgato Stream Deck | Your browser is downloading the plugin       | this version's plugin for Elgato    |
      | an installed copy   | Loupedeck          | Your browser is downloading the plugin       | this version's plugin for Loupedeck |
      | run from its source | Loupedeck          | The Loupedeck plugin could not be downloaded | nothing                             |

  @screen @74/stream-deck-row @decks/stream-deck-app-closed
  Scenario Outline: The row says what is plugged in, until the Stream Deck app is closed
    Given the Stream Deck plugin "1.4.0" is connected, with "<plugged in>"
    When I open the Decks page
    Then "Elgato Stream Deck" says "Connected"
    And "Elgato Stream Deck" says "Plugin 1.4.0"
    And "Elgato Stream Deck" says "<words>"
    And I can press "Open Stream Deck" on "Elgato Stream Deck"
    When I close the Stream Deck app
    Then "Elgato Stream Deck" says "Not connected"
    And "Elgato Stream Deck" says "Last connected just now."
    And the page has no "Open Stream Deck"

    Examples:
      | plugged in                                                     | words                                                                       |
      | a Stream Deck + showing 14 ShowSteward buttons                 | Stream Deck + connected · 14 ShowSteward buttons showing                    |
      | a Stream Deck Neo showing none                                 | Stream Deck Neo connected · no ShowSteward buttons showing                  |
      | a Stream Deck + showing 1, and a Stream Deck Mini showing none | Stream Deck + and Stream Deck Mini connected · 1 ShowSteward button showing |
