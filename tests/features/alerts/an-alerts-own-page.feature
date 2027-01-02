Feature: An alert's own page

  @screen @real-overlay @5/edit-cheer-preview
  Scenario: Opening an alert, and playing it
    Given the theme "Marquee" is on stream
    And I am on the Alerts page
    When I press "Edit" on "Cheer"
    Then the page says "Saved as you go"
    And the page has no "Save"
    And I can press "Back"
    And the preview looks as in "Marquee"
    When I press "Play"
    Then the card moves in the preview
    And nothing shows on stream
    When I press "Test in OBS"
    Then viewers see "alexplays"

  @screen @5/change-goes-to-theme
  Scenario: Going to an alert's look, and back
    Given the theme "Marquee" is on stream
    And I have the cheer alert open
    When I press "Change" on "Looks as in Marquee"
    Then the Themes page opens
    And "Alerts" is chosen
    And "Cheer" is chosen
    When I press "Open Cheer"
    Then "Cheer alert" opens

  @screen @real-overlay @5/sample-name-and-amount @8b/reset-alert-undo
  Scenario: Trying another name, typing my own words, and putting them back
    Given the cheer alert has:
      | what        | is                      |
      | First line  | {user} cheered {amount} |
      | Second line | You are a legend        |
      | Sizes       | 1,000 or more           |
    And I have the cheer alert open
    When I fill in:
      | box      | words    |
      | {user}   | Rookwood |
      | {amount} | 777      |
    And I press "Play"
    Then the preview shows "Rookwood cheered 777"
    When I type "{user} is here" in "First line"
    Then the preview shows "Rookwood is here"
    When I press "Reset to built-in"
    Then I am told "Cheer alert put back to how it came"
    And I am not asked anything
    And the cheer alert is as it came
    When I press "Undo"
    Then "Second line" has the words "You are a legend"
    And the cheer alert has the sizes "1,000 or more"

  @screen @alerts/message-switch-only-with-message
  Scenario Outline: Only alerts with a message have the message switch
    When I open the <alert> alert
    Then the page <has it or not> "Show what the viewer wrote"

    Examples:
      | alert    | has it or not |
      | cheer    | says          |
      | resub    | says          |
      | donation | says          |
      | follow   | has no        |
      | raid     | has no        |

  @screen @5/sound-menu-choices @5/listen-and-no-sound
  Scenario: What an alert can sound like, and listening before I use it
    Given the theme "Marquee" is on stream
    When I open the cheer alert
    Then "Sound" says "Coin drop now. Changes when your theme does"
    When I press "Use another…"
    Then "Sound" is set to "The theme's sound"
    And I can choose these for "Sound":
      | choice                     |
      | The theme's sound          |
      | No sound                   |
      | each of 19 built-in sounds |
      | Choose a file…             |
    When I choose "Fanfare"
    And I press "Listen"
    Then I can hear "Fanfare"
    And "Sound" says "The same in every theme"
    And viewers hear nothing
    When I press "Stop"
    Then I hear nothing
    When I press "Use another…"
    And I choose "No sound"
    Then I can't press "Listen"
