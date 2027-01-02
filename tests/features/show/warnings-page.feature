Feature: Choosing what I am warned about

  @screen @56/page-as-drawn
  Scenario: The Warnings page as it comes
    Given I have just installed ShowSteward
    And OBS has the scenes:
      | scene         |
      | Gameplay      |
      | Be right back |
      | Starting soon |
    When I open the Warnings page
    Then "Warnings" is below "Safety"
    And my settings are:
      | setting                                       | is  |
      | Your microphone is silent                     | on  |
      | Your microphone is muted in OBS               | on  |
      | A waiting scene is up too long                | on  |
      | Frames are being dropped                      | on  |
      | The stream is cutting out                     | on  |
      | Your PC can't keep up, or the disk is filling | on  |
      | A Windows message with a sound                | on  |
      | A voice in your headphones                    | off |
    And "On the dashboard" says "Always"
    And my waiting scenes are "Be right back, Starting soon"

  @screen @56/changes-kept @56/notifications-leave-to-warnings
  Scenario: Changing what I am warned about
    Given I have just installed ShowSteward
    And OBS has the scenes:
      | scene         |
      | Gameplay      |
      | Be right back |
      | Starting soon |
    When I open the Warnings page
    And I turn off "A waiting scene is up too long"
    And I type "5" in "Minutes of silence"
    And I press "Take off Be right back"
    And I choose "Gameplay" for "Add a scene"
    And I go to another page and come back
    Then "A waiting scene is up too long" is off
    And "Minutes of silence" has the words "5"
    And my waiting scenes are "Starting soon, Gameplay"
    And the page has no "Save"
    When "A waiting scene is up too long" is set to "on" in another window
    Then "A waiting scene is up too long" is on
    When I open "Other messages"
    Then the list "Other messages" has:
      | message                       |
      | Connection lost or back       |
      | Raids coming in               |
      | Donations                     |
      | Follows and subs              |
      | Alerts held for your approval |
      | Update ready                  |

  @core @show/warning-settings-after-restart
  Scenario: What I choose to be warned about is kept
    Given "A waiting scene is up too long" is off
    And "Minutes of silence" is set to "5"
    And my waiting scenes are "Starting soon"
    When ShowSteward restarts
    Then "A waiting scene is up too long" is off
    And "Minutes of silence" is set to "5"
    And my waiting scenes are "Starting soon"

  @screen @show/minutes-refused
  Scenario Outline: A number of minutes that makes no sense goes back
    Given "Minutes of silence" is set to "2"
    When I open the Warnings page
    And I type "<typed>" in "Minutes of silence"
    And I press the key "Enter"
    Then I am told "Give a whole number of minutes from 1 to 60."
    And "Minutes of silence" has the words "2"

    Examples:
      | typed |
      | 0     |
      | 61    |
      | two   |

  @screen @56/microphone-named
  Scenario Outline: The page names the microphone it listens to
    Given the microphone chosen in the pre-show check is "<chosen>"
    And OBS has the microphone "<in OBS>"
    When I open the Warnings page
    Then "Your microphone is silent" says "<words>"
    And "Your microphone is muted in OBS" says "<words>"
    When I press "Change" on "Your microphone is silent"
    Then the Studio is open at "Running order, Pre-show check"

    Examples:
      | chosen  | in OBS  | words                                                             |
      | Mic/Aux | Mic/Aux | Listens to Mic/Aux, chosen in the pre-show check.                 |
      | none    | Mic/Aux | Listens to Mic/Aux, found by the pre-show check.                  |
      | none    | none    | No microphone found in OBS yet. Choose one in the pre-show check. |

  @screen @show/no-voice-to-warn-me-with
  Scenario: Without a Read aloud voice the voice can't be turned on
    When every voice is taken off this PC
    And I open the Warnings page
    Then "A voice in your headphones" says "No Read aloud voice yet"
    And I can't turn on "A voice in your headphones"

  @screen @show/voice-row-says-why-it-is-quiet
  Scenario: The voice and the Windows message say why nothing comes
    Given I have a Read aloud voice
    And "Listen sound device" is set to "none"
    And no headphones are plugged in
    When I open the Warnings page
    Then "A voice in your headphones" says "Needs a Listen sound device, so it is never on stream"
    When I press "Hear it"
    Then I am told "Choose a Listen sound device on Music, Audio routing first. The voice plays only there, so it is never on stream."
    When I turn on "A voice in your headphones"
    Then "A voice in your headphones" says "Quiet until you choose a Listen sound device, so it is never on stream"
    When "Listen sound device" is set to "Headphones" in another window
    Then these say:
      | what                       | says                                                 |
      | A voice in your headphones | "Headphones" isn't plugged in, so the voice is quiet |
