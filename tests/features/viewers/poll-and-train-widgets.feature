Feature: Put polls, predictions and hype trains on my overlay

  Background:
    Given I am signed in to Twitch

  @screen @9j/add-three-widgets
  Scenario: Add all three to a layout
    Given I have the layout "Main" open
    When I press "Add widget"
    Then these say:
      | what           | says                 |
      | Poll           | shows while one runs |
      | Prediction     | shows while one runs |
      | Hype train bar | shows while one runs |
    When I choose "Poll"
    Then I am told "Poll added at the top right. It shows only while a poll runs."
    When I press "Add widget"
    And I choose "Prediction"
    Then I am told "Prediction added beside the poll. It shows only while a prediction runs."
    When I press "Add widget"
    And I choose "Hype train bar"
    Then I am told "Hype train bar added at the top. It shows only while a hype train runs."
    When I press "Add widget"
    Then I can't press "Poll"
    And I can't press "Prediction"
    And I can't press "Hype train bar"

  @screen @9j/poll-page-and-test
  Scenario: The settings a poll starts with, and a made-up one to look at
    Given I have the layout "Main" open
    And these widgets are on my overlay:
      | widget |
      | Poll   |
    When I choose "Poll"
    Then my settings are:
      | setting                     | is         |
      | Label above the question    | Poll       |
      | Show each choice's share    | Percentage |
      | Show the time left          | on         |
      | Show the total votes        | on         |
      | Show the winner for         | 10 seconds |
      | Polls started on Twitch too | on         |
      | Text size                   | 100        |
    When I press "Look closer"
    Then the preview shows:
      | words                    |
      | The nether fortress, 46% |
      | A copper lighthouse, 31% |
      | An underwater dome, 23%  |
      | 126 votes                |

  @screen @9j/prediction-page-and-test
  Scenario: The settings a prediction starts with, and a made-up one to look at
    Given I have the layout "Main" open
    And these widgets are on my overlay:
      | widget     |
      | Prediction |
    When I choose "Prediction"
    Then my settings are:
      | setting                      | is                       |
      | Label above the question     | Prediction               |
      | Points                       | on                       |
      | People                       | on                       |
      | Two outcomes are drawn in    | The theme's two colours  |
      | Show the time until it locks | on                       |
      | Show the winner for          | 10 seconds               |
      | When it's cancelled          | Say points were returned |
    When I press "Look closer"
    Then the preview shows:
      | words                                         |
      | Yes, first try, 64%, 12,400 points, 41 people |
      | No chance, 36%, 6,900 points, 27 people       |

  @screen @9j/hype-train-page-and-test @9j/hype-train-alert-words
  Scenario: The settings a hype train bar starts with, a made-up one, and its alert
    Given the hype train alert is on
    And I have the layout "Main" open
    And these widgets are on my overlay:
      | widget         |
      | Hype train bar |
    When I choose "Hype train bar"
    Then my settings are:
      | setting                   | is                         |
      | Show the time left        | on                         |
      | Under the bar             | Top cheerer and top gifter |
      | Say who it is shared with | on                         |
      | Label special trains      | on                         |
      | Text size                 | 100                        |
    And "Start and end alerts" says "Both on · Whistle"
    When I press "Look closer"
    Then the preview shows:
      | words                     |
      | Level 3                   |
      | 62% of the way to level 4 |
    When I press "Close"
    And I press "Edit in Alerts"
    Then "Hype Train" says "Starts and ends; each level shows on the hype train bar"

  @core @viewers/test-poll-in-obs @viewers/test-train-in-obs
  Scenario Outline: Test <widget> in OBS
    Given these widgets are on my overlay:
      | widget   |
      | <widget> |
    When I press "Test in OBS" for "<widget>"
    Then I am told "<told>"
    And on stream, "<widget>" says "<first>"
    And on stream, "<widget>" says "<second>"
    And on stream, "<widget>" says "<third>"
    When 12 seconds pass
    Then <at 12 seconds>
    And no alert plays
    When <the rest> pass
    Then on stream, "<widget>" isn't showing
    And nothing is sent to Twitch

    Examples:
      | widget         | told                                                          | first                                         | second                                  | third                            | at 12 seconds                                             | the rest   |
      | Poll           | A sample poll is showing on your overlay for 20 seconds       | The nether fortress, 46%                      | A copper lighthouse, 31%                | An underwater dome, 23%          | on stream, "The nether fortress" is the winner in "Poll"  | 8 seconds  |
      | Prediction     | A sample prediction is showing on your overlay for 20 seconds | Yes, first try, 64%, 12,400 points, 41 people | No chance, 36%, 6,900 points, 27 people | Do we beat the wither first try? | on stream, "Yes, first try" is the winner in "Prediction" | 8 seconds  |
      | Hype train bar | A sample hype train is running on your overlay for 30 seconds | Level 3                                       | 62% of the way to level 4               | Top bits tin_can_tom             | on stream, "Hype train bar" says "Level 4"                | 18 seconds |

  @core @viewers/test-never-covers-real
  Scenario: A test never covers a real poll
    Given these widgets are on my overlay:
      | widget |
      | Poll   |
    And the poll "Which boss first?" is running
    When I press "Test in OBS" for "Poll"
    Then on stream, "Poll" says "Which boss first?"
    And I am told "A real poll is running, so it shows instead of the sample."

  @core @9j/follow-the-theme
  Scenario Outline: All three follow my theme
    Given these widgets are on my overlay:
      | widget         |
      | Poll           |
      | Prediction     |
      | Hype train bar |
    And the poll "Where next?" is running
    And the prediction "Do we beat it?" is running
    And a hype train starts
    When I put the theme "<theme>" on stream
    Then on stream, these are drawn in "<theme>":
      | widget         |
      | Poll           |
      | Prediction     |
      | Hype train bar |

    Examples:
      | theme |
      | Neon  |
      | Cosy  |
      | Clean |
