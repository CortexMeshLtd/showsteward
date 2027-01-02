Feature: Run a Twitch prediction from my dashboard

  Background:
    Given I am signed in to Twitch
    And my channel is an Affiliate
    And the Poll and prediction panel is on my dashboard

  @core @viewers/start-a-prediction
  Scenario: Start a prediction, and pick its winner before the next
    When I start the prediction "Do we beat the wither first try?", with:
      | what                    | is                        |
      | Outcomes                | Yes, first try; No chance |
      | Viewers can predict for | 1 minute                  |
    Then on Twitch, "Do we beat the wither first try?" has:
      | what                    | is                        |
      | Outcomes                | Yes, first try; No chance |
      | Viewers can predict for | 1 minute                  |
    And I am told "Prediction started on Twitch"
    When I press "Lock now"
    And I start the prediction "Where next?"
    Then I am told 'Twitch runs one prediction at a time. Pick the winner of "Do we beat the wither first try?", or cancel it, first.'
    And on Twitch, "Do we beat the wither first try?" is "locked"

  @screen @9j/pay-out-or-cancel
  Scenario: Nothing is paid out or cancelled until I have said yes
    Given the prediction "Do we beat the wither first try?" is locked, with:
      | outcome        | points | people |
      | Yes, first try | 12,400 | 41     |
      | No chance      | 6,900  | 27     |
    When I open the dashboard
    Then the Poll and prediction panel says "Which one happened? Press Won on its line."
    And I can press "Won" on "Yes, first try"
    When I press "Won" on "No chance"
    Then I am asked '"No chance" won?'
    And the page says "The 27 people who chose it share all 19,300 points. This can't be undone."
    When I answer "Cancel"
    And I press "Cancel and give points back…"
    Then I am asked "Cancel the prediction?"
    And the page says "Everyone gets back the points they put in. Nobody wins."
    When I answer "Keep it"
    Then the Poll and prediction panel says "Which one happened? Press Won on its line."
    And ShowSteward isn't asked to do anything

  @screen @viewers/pay-out-check-words
  Scenario Outline: The check says who gets the points when <people> chose it
    Given the prediction "Do we beat the wither first try?" is locked, with:
      | outcome        | points   | people   |
      | Yes, first try | <others> | 12       |
      | No chance      | <points> | <people> |
    When I press "Won" on "No chance"
    Then I am asked '"No chance" won?'
    And the page says "<words>"

    Examples:
      | others | points | people | words                                                                                                   |
      | 400    | 100    | 1      | The 1 person who chose it gets all 500 points. This can't be undone.                                    |
      | 500    | 0      | 0      | Nobody chose it, so nobody wins points and the points put on the others are gone. This can't be undone. |

  @screen @viewers/pay-out-again
  Scenario: Twitch can't be reached when I pay out
    Given the prediction "Do we beat the wither first try?" is locked, with:
      | outcome        | points | people |
      | Yes, first try | 12,400 | 41     |
      | No chance      | 6,900  | 27     |
    And Twitch can't be reached
    When I press "Won" on "No chance"
    And I answer "Pay out"
    Then the Poll and prediction panel says "Couldn't pay out"
    And I can press "Try again"
    And the Poll and prediction panel says "Which one happened? Press Won on its line."

  @screen @viewers/prediction-result-panel
  Scenario Outline: What the panel says when a prediction is over: <result>
    Given the prediction "Do we beat the wither first try?" is locked, with:
      | what                    | is                        |
      | Outcomes                | Yes, first try; No chance |
      | Points                  | 12,400; <points>          |
      | People                  | 41; <people>              |
      | Viewers can predict for | 5 minutes                 |
    When the prediction ends, as "<result>"
    Then the Poll and prediction panel says <words>
    And I can press "Start another prediction"
    When I press "Run it again"
    Then the form has:
      | box                     | words                            |
      | Question                | Do we beat the wither first try? |
      | Outcomes                | Yes, first try; No chance        |
      | Viewers can predict for | 5 min                            |

    Examples:
      | points | people | result                                                        | words                                                                    |
      | 6,900  | 27     | Yes, first try won, and Kettle_Kat won the most, 2,300 points | "41 people shared 19,300 points. Biggest win: Kettle_Kat, 2,300 points." |
      | 0      | 0      | No chance won                                                 | 'Nobody chose "No chance", so nobody won points.'                        |
      | 6,900  | 27     | I cancelled it                                                | "Everyone got their points back."                                        |

  @screen @9j/won-buttons-by-width
  Scenario: The Won buttons fit a narrow panel, and still ask first
    Given the prediction "Do we beat the wither first try?" is locked, with:
      | outcome        | points | people |
      | Yes, first try | 12,400 | 41     |
      | No chance      | 6,900  | 27     |
    When I make the Poll and prediction panel 320 pixels wide
    Then "Yes, first try" says "12,400"
    And the button "Won" on "Yes, first try" shows "its picture alone"
    And a screen reader reads that button as '"Yes, first try" won'
    And nothing is cut off in the Poll and prediction panel
    When I press "Won" on "No chance"
    Then I am asked '"No chance" won?'
    When I answer "Cancel"
    And I make the Poll and prediction panel 640 pixels wide
    Then "Yes, first try" says "12,400 points · 41 people"
    And the button "Won" on "Yes, first try" shows "its picture and its word"
    And a screen reader reads that button as '"Yes, first try" won'
    And nothing is cut off in the Poll and prediction panel

  @core @viewers/assistant-lock-asks-first
  Scenario: My assistant locks a prediction only when I allow it
    Given my assistant is connected
    And the prediction "Do we beat the wither first try?" is running
    When my assistant asks to "Lock the prediction"
    Then I am asked:
      | question            | why                                            |
      | Lock the prediction | Nobody can change their bet once it is locked. |
    And on Twitch, "Do we beat the wither first try?" is "running"
    When I answer "Not now"
    Then my assistant is told 'The streamer chose "Not now" on their PC, so it was not done.'
    And on Twitch, "Do we beat the wither first try?" is "running"
    When my assistant asks to "Lock the prediction"
    And I answer "Allow"
    Then on Twitch, "Do we beat the wither first try?" is "locked"
