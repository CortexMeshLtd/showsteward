Feature: The pill at the top, and the Connections list behind it

  @screen @2/pill-opens-connections
  Scenario: Everything ShowSteward is connected to, and its details
    Given I am signed in to Twitch as "MyChannel"
    And OBS 33.0.3 is open
    And OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | BRB    | Main   |
      | Ending | Main   |
    When I open the dashboard
    Then the pill at the top says "All good" in green
    When I press "Details" on "OBS"
    Then the OBS panel says:
      | words      |
      | Healthy    |
      | OBS 33.0.3 |
    And the scene menu has:
      | scene  |
      | Gaming |
      | BRB    |
      | Ending |
    When I press the pill at the top
    Then the list "Connections" starts with:
      | what           | says                          | dot   |
      | Twitch         | Signed in as MyChannel        | green |
      | OBS            | 33.0.3 · overlay connected    | green |
      | Overlays       | The overlay server is running | green |
      | Twitch charity | Listening · no donations yet  | green |
      | ShowSteward    | Everything else is working    | green |
    When I press "Open diagnostics"
    Then the Diagnostics page opens

  @screen @shell/fix-obs-from-the-list @shell/fix-overlay-from-the-list
  Scenario: Fixing OBS and the overlay from the list
    Given the scene on air is "Gaming"
    And I gave the scene "Gaming" the layout "Main"
    And my connections are:
      | what                                      | is             |
      | OBS                                       | not answering  |
      | the overlay in "Gaming", the scene on air | taken out      |
      | ShowSteward Music in OBS                  | in every scene |
    When I press the pill at the top
    And OBS is there again, before ShowSteward tries it
    And I press "Fix" on "OBS"
    Then OBS is connected
    When 1 second passes
    And I press "Fix" on "OBS"
    And I press "Put it back"
    Then the source "ShowSteward Overlay: Main" is in the scene "Gaming"
    When 3 seconds pass
    And I press the pill at the top
    Then "OBS" says "33.0.3 · overlay and music sources connected"
    And the page has no "Fix"

  @screen @shell/connections-closes
  Scenario: The list closes with a key, and the keyboard is back where it was
    Given the dashboard is open
    When I press the pill at the top
    And I press the key "Esc"
    Then "Connections" closes
    And the keyboard is on the pill

  @screen @shell/pill-words @shell/sign-in-again-card
  Scenario Outline: The pill says "<pill>", and the dashboard why
    Given my connections are:
      | what                                      | is        |
      | Twitch                                    | <Twitch>  |
      | my bot account                            | <bot>     |
      | OBS                                       | <OBS>     |
      | the overlay in "Gaming", the scene on air | <overlay> |
    And I am <live or not>
    When I open the dashboard
    Then the pill at the top says "<pill>" in <colour>
    And the dashboard says:
      | words   |
      | <words> |

    Examples:
      | Twitch                  | bot                     | OBS       | overlay   | live or not | pill               | colour | words                                        |
      | signed out by Twitch    | connected               | connected | there     | not live    | Twitch signed out  | amber  | Twitch needs you to sign in again            |
      | connected               | signed out by Twitch    | connected | there     | not live    | Bot signed out     | amber  | Your bot account needs you to sign in again  |
      | not reached             | connected               | connected | there     | not live    | Twitch not reached | amber  | ShowSteward can't reach Twitch right now     |
      | connected               | connected               | closed    | there     | live        | OBS not found      | amber  | ShowSteward can't find OBS                   |
      | connected               | connected               | closed    | there     | not live    | OBS closed         | grey   | ShowSteward can't find OBS                   |
      | connected               | connected               | connected | taken out | not live    | 1 to look at       | amber  | No overlay in "Gaming", the scene on air     |
      | not reached             | connected               | connected | taken out | not live    | 2 to look at       | amber  | ShowSteward can't reach Twitch right now     |

  @screen @shell/no-card-without-obs
  Scenario Outline: Nothing is said about an OBS I don't use: <OBS>
    Given my connections are:
      | what | is    |
      | OBS  | <OBS> |
    When I open the dashboard
    Then the pill at the top says "<pill>" in grey
    And the dashboard doesn't say "ShowSteward can't find OBS"

    Examples:
      | OBS                                                    | pill             |
      | never set up                                           | OBS not set up   |
      | closed, with "Connect when ShowSteward starts" off     | OBS switched off |
