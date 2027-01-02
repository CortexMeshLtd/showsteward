Feature: Run a Twitch poll from my dashboard

  Background:
    Given I am signed in to Twitch
    And my channel is an Affiliate
    And the Poll and prediction panel is on my dashboard

  @core @9j/real-poll-with-points
  Scenario: Start a poll, once the one before it has ended
    Given the poll "Which boss first?" is running
    When I start the poll "Where do we build next?"
    Then I am told 'Twitch runs one poll at a time. "Which boss first?" is running.'
    And on Twitch, "Which boss first?" is "running"
    When I end the poll "Which boss first?" on Twitch's own page
    But Twitch doesn't tell ShowSteward
    And I start the poll "Where do we build next?", with:
      | what                       | is                                                    |
      | Choices                    | Castle, Dome, Lighthouse, Nether fortress, Tree house |
      | Voting is open for         | 1 minute                                              |
      | Points for each extra vote | 100                                                   |
    Then on Twitch, "Where do we build next?" has:
      | what                       | is                                                    |
      | Choices                    | Castle, Dome, Lighthouse, Nether fortress, Tree house |
      | Voting is open for         | 1 minute                                              |
      | Points for each extra vote | 100                                                   |
    And I am told "Poll started on Twitch"

  @core @viewers/poll-refused
  Scenario Outline: Twitch refuses my <kind>, as "<reason>"
    Given Twitch refuses, as "<reason>"
    When I start the <kind> "Where next?"
    Then I am told "<words>"
    And no <kind> is on my dashboard

    Examples:
      | kind       | reason                                  | words                                                                                                   |
      | poll       | AutoMod didn't allow it                 | Twitch's AutoMod didn't allow the question or one of the choices. Change it and press Start poll again. |
      | poll       | Channel points are off, for extra votes | Channel points are off on your channel.                                                                 |
      | prediction | Channel points are off                  | Channel points are off on your channel.                                                                 |

  @screen @viewers/poll-refused-panel
  Scenario Outline: The panel says why it didn't start, and keeps what I wrote ("<title>")
    Given I am writing the <kind> "Where next?", with "Castle" and "Dome"
    And Twitch refuses, as "<reason>"
    When I press "Start <kind>"
    Then the Poll and prediction panel says "<title>"
    And "Question" has the words "Where next?"

    Examples:
      | kind       | reason                                  | title                                  |
      | poll       | AutoMod didn't allow it                 | Couldn't start the poll                |
      | poll       | Channel points are off, for extra votes | Channel points are off on your channel |
      | prediction | Channel points are off                  | Predictions need channel points        |

  @screen @viewers/poll-already-running
  Scenario: End the other poll from the panel
    Given I am writing the poll "Where next?", with "Castle" and "Dome"
    When the poll "Which boss first?" starts on Twitch's own page
    And I press "Start poll"
    Then the Poll and prediction panel says "A poll is already running"
    And I can press "End it"
    And "Question" has the words "Where next?"

  @screen @viewers/prediction-already-locked
  Scenario: Another prediction is waiting for its winner
    Given I am writing the prediction "Where next?", with "Castle" and "Dome"
    When the prediction "Do we beat it?" is locked on Twitch's own page
    And I press "Start prediction"
    Then the Poll and prediction panel says "A prediction is still waiting for its winner"
    And "Question" has the words "Where next?"

  @screen @viewers/poll-form-start
  Scenario: Write a poll with 5 choices, and find it again
    When I open the dashboard
    And I press "Start a poll"
    Then "Choice 1" is empty
    And "Choice 2" is empty
    And the page has no "Choice 3"
    And "Voting is open for" is set to "2 min"
    And "Extra votes with channel points" is off
    When I press "Add a choice" 3 times
    Then "Choice 5" is empty
    And the page has no "Add a choice"
    When I type "Where next?" in "Question"
    And I choose "Prediction"
    And I choose "Poll"
    Then "Question" has the words "Where next?"

  @screen @viewers/poll-cant-start
  Scenario Outline: A <kind> that isn't right doesn't start: "<box>" set to "<typed>"
    Given I am writing the <kind> "Where next?", with "Castle" and "Dome"
    When I set "<box>" to "<typed>"
    And I press "Start <kind>"
    Then I am told "<words>"
    And ShowSteward isn't asked to do anything

    Examples:
      | kind       | box       | typed  | words                                          |
      | poll       | Question  |        | Type the question.                             |
      | poll       | Choice 2  |        | A poll needs at least 2 choices.               |
      | poll       | Choice 2  | castle | Two choices are the same. Change one of them.  |
      | prediction | Outcome 2 |        | A prediction needs at least 2 outcomes.        |
      | prediction | Outcome 2 | castle | Two outcomes are the same. Change one of them. |

  @screen @viewers/extra-votes-cost
  Scenario: Extra votes must cost something
    Given I am writing the poll "Where next?", with "Castle" and "Dome"
    When I turn on "Extra votes with channel points"
    And I set "Points for each extra vote" to "0"
    And I press "Start poll"
    Then I am told "Extra votes can cost 1 to 1,000,000 channel points each."
    And ShowSteward isn't asked to do anything
    When I set "Points for each extra vote" to "250"
    And I press "Start poll"
    Then ShowSteward is asked to "Start a poll", with:
      | what                       | is  |
      | Points for each extra vote | 250 |

  @screen @viewers/time-out-of-range
  Scenario Outline: A time that Twitch doesn't take: "<typed>" for a <kind>
    Given I am writing the <kind> "Where next?", with "Castle" and "Dome"
    When I choose "Other…" for "<box>"
    And I set "<box>" to "<typed>"
    And I press "Start <kind>"
    Then I am told "<words>"
    And ShowSteward isn't asked to do anything

    Examples:
      | kind       | box                     | typed | words                                            |
      | poll       | Voting is open for      | 0:14  | Voting can be open for 15 seconds to 30 minutes. |
      | poll       | Voting is open for      | 31:00 | Voting can be open for 15 seconds to 30 minutes. |
      | prediction | Viewers can predict for | 31:00 | Viewers can predict for 1 second to 30 minutes.  |

  @screen @viewers/poll-other-time
  Scenario Outline: Type how long voting is open, as "<typed>"
    Given I am writing the poll "Where next?", with "Castle" and "Dome"
    When I choose "Other…" for "Voting is open for"
    And I set "Voting is open for" to "<typed>"
    And I press "Start poll"
    Then ShowSteward is asked to "Start a poll", with:
      | what               | is     |
      | Voting is open for | <time> |

    Examples:
      | typed | time                |
      | 1:30  | 1 minute 30 seconds |
      | 90    | 1 minute 30 seconds |
      | 2m    | 2 minutes           |

  @screen @viewers/poll-votes-live
  Scenario: Watch the votes come in, see who won and ask again
    Given I have asked these questions:
      | question          | choices                            |
      | Which boss first? | The wither, The dragon, The warden |
    And the poll "Where do we build next?" is running, with:
      | what                       | is                                                           |
      | Choices                    | The nether fortress, A copper lighthouse, An underwater dome |
      | Votes                      | 58, 39, 29                                                   |
      | Voting is open for         | 5 minutes                                                    |
      | Points for each extra vote | 250                                                          |
    When I open the dashboard
    Then the Poll and prediction panel says:
      | words                                |
      | Poll running                         |
      | 5:00                                 |
      | The nether fortress · 58 votes · 46% |
      | A copper lighthouse · 39 votes · 31% |
      | An underwater dome · 29 votes · 23%  |
    When the poll ends
    Then the Poll and prediction panel says "Poll ended"
    And "The nether fortress" says "(won)"
    And I can press "Start another poll"
    When I press "Run it again"
    Then the form has:
      | box                             | words                                                        |
      | Question                        | Where do we build next?                                      |
      | Choices                         | The nether fortress, A copper lighthouse, An underwater dome |
      | Voting is open for              | 5 min                                                        |
      | Extra votes with channel points | on                                                           |
      | Points for each extra vote      | 250 points a vote                                            |
    When I choose "Which boss first? (3 choices)" in the menu of "Recent questions"
    Then the form has:
      | box      | words                              |
      | Question | Which boss first?                  |
      | Choices  | The wither, The dragon, The warden |

  @core @viewers/recent-questions
  Scenario: My last 10 questions are kept
    Given I have asked the questions "Question 1" to "Question 10"
    When I start the poll "Question 11"
    Then the list "Recent questions" has 10 rows
    And the list "Recent questions" goes from "Question 11" to "Question 2"

  @screen @viewers/last-poll-line
  Scenario Outline: The panel remembers how the last <kind> went: <result>
    Given my last <kind> ended 1 hour ago, and "<result>"
    When I open the dashboard
    Then the Poll and prediction panel says <words>

    Examples:
      | kind       | result                                 | words                                                  |
      | poll       | The wither got 61% of the votes        | "The wither won with 61%."                             |
      | poll       | The wither and The dragon each got 50% | "The wither and The dragon tied with 50% each."        |
      | poll       | nobody voted                           | "Nobody voted."                                        |
      | poll       | Twitch's moderation took it down       | "Twitch's moderation took it down."                    |
      | prediction | I paid out Yes, first try              | '"Yes, first try" won.'                                |
      | prediction | I cancelled it                         | "It was cancelled and everyone got their points back." |

  @by-hand @viewers/poll-on-real-twitch @to-build
  Scenario: Viewers can vote in my poll on Twitch
    Given I am live
    And a friend is watching my stream on Twitch
    When I start the poll "Where next?"
    Then my friend sees it on Twitch and can vote
    And the vote shows in my dashboard and on stream
