Feature: Make a voice that sounds like me

  @screen @9k/make-own-voice @sounds/voice-recording-checked @sounds/new-voice-is-usual @9k/rename-and-delete-voice
  Scenario: From recording my voice to using it as my usual one
    Given I am making the voice "Cosy me"
    When I record the passage
    Then "Your recording" says "Ready to use"
    And "Your recording" has 3 ticks
    When I press "Use this recording"
    And I press "Save this voice"
    Then the page says:
      | words            |
      | Cosy me is ready |
      | on this PC       |
    When I press "Make it my usual voice"
    And I press "Back"
    Then the page says "Cosy me saved"
    And "Cosy me" says "New"
    And my usual voice on the page is "Cosy me"
    When I press "Rename" on "Cosy me"
    And I type "Late night me" in "New name for Cosy me"
    And I press the key "Enter"
    Then I am told "Renamed to Late night me"
    When I press "Delete" on "Late night me"
    Then I am asked 'Delete "Late night me"?'

  @screen @sounds/delete-voice-asks @sounds/voice-deleted-said
  Scenario: Deleting my voice asks first
    Given I have a voice of my own called "Late night me"
    And I am on the Read aloud page
    When I press "Delete" on "Late night me"
    And I answer "Keep it"
    Then the page says "Late night me"
    When I press "Delete" on "Late night me"
    And I answer "Delete"
    Then I am told "Late night me deleted"

  @core @sounds/deleted-usual-voice @sounds/voice-stays-here
  Scenario: My voice never leaves my computer, and another takes over when I delete it
    Given I have a voice of my own called "Late night me"
    And my usual voice is "Late night me"
    When I save a "set-up file"
    Then the file "set-up file" has none of these:
      | words         |
      | Late night me |
      | Its recording |
    When I delete the voice "Late night me"
    Then my usual voice is "Stuart Bell"
    And there is no voice "Late night me"

  @screen @sounds/voice-needs-name
  Scenario Outline: A voice can't be called "<name>"
    Given I have a voice of my own called "Cosy me"
    And I am making another voice
    When I type "<name>" in "Voice name"
    And I press "Continue"
    Then I am told '<words>'

    Examples:
      | name    | words                                      |
      |         | Give your voice a name.                    |
      | cosy ME | You already have a voice called "cosy ME". |

  @core @sounds/voice-recording-refused
  Scenario Outline: No voice can be made from a recording that <recording>
    Given I am making the voice "Cosy me"
    When I stop a recording that "<recording>"
    Then the recording is refused, as "<what is wrong>"
    And there is no voice "Cosy me"

    Examples:
      | recording                | what is wrong |
      | has 9 seconds of talking | too short     |
      | is too quiet             | too quiet     |

  @core @sounds/voice-made-from-recording
  Scenario: A good recording becomes a voice that viewers hear
    Given my overlay is open in OBS
    And I am making the voice "Cosy me"
    When I stop a recording that "has 18 seconds of talking"
    And I press "Save this voice"
    And I set "Usual voice" to "Cosy me"
    And I test Read aloud in OBS
    Then viewers can hear a sentence read in the voice "Cosy me"

  @screen @sounds/voice-recording-words @sounds/noisy-recording-used
  Scenario: The page says what was wrong with a recording, and a noisy one can still be used
    Given I am making the voice "Cosy me"
    When I stop a recording that "has 9 seconds of talking"
    Then the page says "That was a bit short"
    When I press "Record again"
    And I stop a recording that "is too quiet"
    Then the page says "That was too quiet"
    When I press "Record again"
    And I stop a recording that "has loud music behind me"
    Then the page says "There's a lot of noise behind you"
    And I can press "Record again"
    When I press "Use it anyway"
    Then ShowSteward is asked to "Make a voice from the recording"

  @screen @sounds/record-with-space @sounds/recording-stops-itself @sounds/leave-recording-asks
  Scenario: Space or 40 seconds stop a recording, and leaving with one asks me first
    Given I am making the voice "Cosy me"
    When I press the key "Space"
    And I press the key "Space"
    Then the recording stops and is checked
    When I press "Record again"
    And 40 seconds pass
    Then the recording stops and is checked
    When I press "Read aloud" on "the menu"
    Then I am asked "If you leave without saving, the recording is thrown away."
    When I answer "Keep editing"
    Then "Your recording" is in view

  @screen @sounds/microphone-let-go
  Scenario: My microphone is let go when I leave the page, even one that was slow to open
    When I am making the voice "Cosy me"
    Then my microphone is in use
    When I press "Read aloud" on "the menu"
    Then my microphone isn't in use
    When I leave the page before my microphone has opened
    Then my microphone isn't in use

  @screen @sounds/microphone-refused
  Scenario: I am told when Windows keeps my microphone from ShowSteward
    Given Windows doesn't let ShowSteward use the microphone
    When I am making the voice "Cosy me"
    Then the page says "ShowSteward can't use your microphone"
    And I can press:
      | button                   |
      | Open microphone settings |
      | Try again                |
