Feature: A rule that starts or stops recording asks me first

  Background:
    Given I have the rule "Going live", with:
      | what         | is                   |
      | When it runs | OBS starts streaming |
      | Step         | Start recording      |
    And I have the rule "Stream ends", with:
      | what         | is                  |
      | When it runs | OBS stops streaming |
      | Step         | Stop recording      |

  @core @9h/going-live-asks-recording @9h/allow-by-keyboard
  Scenario: Going live asks whether to record, and I allow it
    When OBS starts streaming
    Then I am asked "Start recording in OBS?"
    And OBS isn't recording
    When I answer "Allow"
    Then OBS is recording
    And Activity says 'Recording started · you allowed "Going live"'

  @screen @9h/escape-then-start-recording @9h/no-answer-in-a-minute @obs/first-answer-counts
  Scenario Outline: I say no or nothing, then change my mind
    Given the Studio is open
    And the dashboard is open
    When OBS starts streaming
    And <I don't allow it>
    Then the question goes from every window
    And OBS isn't recording
    And Activity says 'Recording not started · <why>'
    When I press "Start recording"
    Then OBS is recording
    And I am not asked anything
    And Activity says "Recording started · you pressed Start recording"

    Examples:
      | I don't allow it   | why                                     |
      | I answer "Not now" | you chose Not now for "Going live"      |
      | 60 seconds pass    | no answer to "Going live" in 60 seconds |

  @core @9h/already-recording @9h/stop-recording-asks
  Scenario: OBS is recording already, and the end of the stream asks whether to stop
    When OBS starts recording
    And OBS starts streaming
    Then I am not asked anything
    And OBS is recording
    And Activity says '"Going live" asked to start recording, but OBS was already recording, so nothing was asked'
    When OBS stops streaming
    Then I am asked "Stop recording in OBS?"
    And OBS is recording
    When I answer "Allow"
    Then OBS isn't recording

  @core @obs/nothing-to-stop
  Scenario: The end of the stream asks nothing when OBS isn't recording
    When OBS starts streaming
    And I answer "Not now"
    And OBS stops streaming
    Then I am not asked anything
    And Activity says '"Stream ends" asked to stop recording, but OBS wasn't recording, so nothing was asked'

  @core @obs/recording-folder-full
  Scenario: OBS can't record after all
    Given OBS can't write to its recording folder
    When OBS starts streaming
    And I answer "Allow"
    Then OBS isn't recording
    And Activity says "Recording didn't start: OBS says the recording folder can't be written to"

  @core @obs/questions-wait-in-line
  Scenario: Five questions wait their turn, and a sixth isn't asked
    When 5 rules ask to start recording
    Then I am asked for the first of them
    When another rule asks to start recording
    Then Activity says "ShowSteward is already asking you about 5 recording changes. Answer those on the dashboard first."
    When 50 seconds pass
    And I answer "Not now"
    Then I am asked for the second of them
    When 59 seconds pass
    Then I am asked for the second of them
    When 1 second passes
    Then I am asked for the third of them

  @journey @obs/question-opens-dashboard
  Scenario: Every window is closed when a rule asks
    Given every window is closed
    When OBS starts streaming
    Then the dashboard opens
    And I am asked "Start recording in OBS?"

  @screen @obs/question-answered-by-keyboard @obs/recording-question-words
  Scenario Outline: The question says why it is asked, and can be answered with the keyboard
    Given the dashboard is open
    When OBS starts streaming
    Then I am asked "Start recording in OBS?"
    And the page says:
      | words                                                                     |
      | Your rule "Going live" asks to.                                           |
      | It runs when OBS starts streaming. Nothing happens unless you allow it.   |
      | It waits 60 more seconds for your answer. With no answer, it is not done. |
    And the keyboard is on "Not now"
    When 10 seconds pass
    Then the page says "It waits 50 more seconds for your answer. With no answer, it is not done."
    When I press the keys "<keys>"
    Then ShowSteward is asked to "<answer>"
    And I am told "<words>"

    Examples:
      | keys       | answer              | words                              |
      | Tab, Enter | Allow the recording | Recording started                  |
      | Enter      | Not record          | Not done: recording wasn't started |
      | Esc        | Not record          | Not done: recording wasn't started |

  @screen @obs/stop-question-words
  Scenario: The question to stop says how long I have recorded
    Given the dashboard is open
    And OBS has been recording for "0:01:05"
    When OBS stops streaming
    Then I am asked "Stop recording in OBS?"
    And the page says:
      | words                                                                                                      |
      | Your rule "Stream ends" asks to.                                                                           |
      | It runs when OBS stops streaming. OBS has been recording for 0:01:05. Nothing happens unless you allow it. |
