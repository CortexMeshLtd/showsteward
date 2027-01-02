Feature: Diagnostics

  @core @2/health-checks-pass @shell/overlay-check-names-scene
  Scenario: Nothing is wrong, and then only the overlay is missing
    Given I am signed in to Twitch
    And OBS has the scenes:
      | scene  | layout |
      | Gaming | Main   |
      | BRB    |        |
    When the checks are run
    Then Diagnostics says:
      | check          | how it is |
      | twitch         | passes    |
      | OBS            | passes    |
      | overlay in OBS | passes    |
    And no other check is a problem or a warning
    When I switch to the scene "BRB"
    Then Diagnostics says:
      | check          | how it is | why                                                                                              |
      | overlay in OBS | warns     | The ShowSteward Overlay is not in "BRB", the scene on air, so viewers will not see alerts there. |
    And no other check is a problem or a warning

  @screen @shell/diagnostics-order @shell/diagnostics-tiles
  Scenario: What needs me comes first, and the totals take me there
    Given Diagnostics says:
      | check          | how it is |
      | twitch         | passes    |
      | plex           | is off    |
      | overlay in OBS | warns     |
      | alerts         | passes    |
      | OBS            | fails     |
    When I open the Diagnostics page
    Then the list "Health checks" has:
      | check           | how it is  |
      | OBS             | Problem    |
      | Overlay in OBS  | Warning    |
      | Plex            | Not set up |
      | 2 checks passed | Show them  |
    When I press "Problems: 1. Show them"
    Then the keyboard is on "OBS"
    When I press "Warnings: 1. Show them"
    Then the keyboard is on "Overlay in OBS"
    When I press "Passed: 2. Show them"
    Then the keyboard is on "Twitch"
    And "Alerts" is in the list

  @screen @2/widget-looks-check
  Scenario Outline: What the check of my HTML says
    Given <my theme>
    And the theme "Nook" is on stream
    When I open the Diagnostics page
    And I press "Show them"
    Then "Widget HTML" says "<words>"

    Examples:
      | my theme                                   | words                                         |
      | I have the theme "Nook"                    | Every widget and alert uses its built-in HTML |
      | my theme "Nook" has my own HTML for "Chat" | HTML of your own is in use in 1 place         |

  @screen @2/background-service-details @shell/diagnostics-while-service-is-away
  Scenario: The background service, and what is still known once it goes
    Given it is "19:00"
    And ShowSteward has been running for 5 minutes
    When I open the Diagnostics page
    Then these say:
      | what        | says      |
      | Protocol    | 1         |
      | Running for | 5 min 0 s |
    And "Version" says which one it runs on
    And "Node" says which one it runs on
    When I press "Show them"
    And 1 minute passes
    Then "Running for" says "6 min"
    When ShowSteward doesn't answer the page
    Then the page says "The background service is not answering"
    And "Problems" says "1"
    And "Twitch" says "as of 19:05"
    And "Twitch" is grey
    And "OBS" says "as of 19:05"
    And "OBS" is grey
