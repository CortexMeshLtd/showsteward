Feature: Music in rules

  @screen @9t/one-track-needs-track @9t/lower-queue-raise-steps @music/rule-back-to-playlist
  Scenario: Building a rule that lowers the music, queues a playlist and raises it again
    Given I have a playlist "Cosy building" with 3 songs
    And I have a new rule open
    When I type "Cosy moment" in "Rule name"
    And I add the trigger "Someone chats"
    And I add the step "Play a playlist or a track"
    And I choose "One track"
    Then "Find a track in your music library" has the words ""
    When I press "Save"
    Then the page says "Not saved yet: choose a track"
    When I choose "A playlist"
    And I choose "Cosy building"
    Then the page says 'Play the playlist "Cosy building"'
    And the page doesn't say "Not saved yet: choose a track"
    When I choose "At the end of the queue" for "When"
    And I add a step before it that lowers the music, and one after it that raises it back
    Then the rule has the steps:
      | step                               | how                                  |
      | Lower the music                    | To 20% on stream, over half a second |
      | Queue the playlist "Cosy building" | At the end of the queue              |
      | Raise the music back               | To where it was, over 2 seconds      |

  @core @music/rule-test-changes-nothing @music/rule-lowers-and-raises @music/stopped-rule-raises-back
  Scenario: Testing a rule changes nothing, and running it lowers the music for a while
    Given music is playing
    And the music is at 45
    And I have a playlist "Cosy building" with 3 songs
    And I have the rule "Cosy moment", with:
      | step                                        |
      | Lower the music to 20%                      |
      | Put "Cosy building" at the end of the queue |
      | Wait 10 seconds                             |
      | Raise the music back                        |
    When I test the rule "Cosy moment"
    And 10 seconds pass
    Then the rule's run says:
      | words                                                        |
      | Test run: would lower the music to 20%.                      |
      | Test run: would put "Cosy building" at the end of the queue. |
      | Test run: would raise the music back to 45%.                 |
    And the music is at 45
    And nothing is up next
    When the rule "Cosy moment" runs
    And 9 seconds pass
    Then the music is at 20
    When 4 seconds pass
    Then the music is at 45
    When the rule "Cosy moment" runs
    And I stop the rule "Cosy moment"
    And 1 second passes
    Then the music is at 45

  @core @music/rule-never-louder @music/two-rules-lower @music/slider-ends-lowering
  Scenario: Two rules lower the music, and my own hand on the slider beats both
    Given the music is at 45
    And the rule "Quiet" has lowered the music to 20%
    And the rule "Softer" has lowered the music to 30%
    When the rule "Quiet" raises the music back
    Then the music is at 30
    And the rule's run says "Music stays lowered until another rule has finished with it"
    When I set "Stream" to "60"
    Then the music is at 60
    When the rule "Softer" raises the music back
    Then the music is at 60
    When I set "Stream" to "10"
    And the rule "Quiet" lowers the music to 20%
    Then the music is at 10
    And the rule's run says "Music lowered to 10%"

  @core @music/rule-queues-choices
  Scenario: Where in the queue a rule puts its track
    Given "First Light" is playing
    And up next are:
      | song  |
      | Amber |
    And I have these rules:
      | name      | plays       | when                        |
      | At last   | Low Sun     | At the end of the queue     |
      | Next up   | Second Wind | After the track playing now |
      | Right now | Glasshouse  | Now                         |
    When the rule "At last" runs
    And the rule "Next up" runs
    Then "First Light" is playing
    And up next are:
      | song        |
      | Second Wind |
      | Amber       |
      | Low Sun     |
    When the rule "Right now" runs
    Then "Glasshouse" is playing
    And up next are:
      | song        |
      | Second Wind |
      | Amber       |
      | Low Sun     |

  @core @music/rule-music-gone @music/rule-music-gone-before-it-runs
  Scenario: A rule says that its music has gone, before it runs and as it runs
    Given "First Light" is playing
    And I have a playlist "Cosy building" with 3 songs
    And I have these songs:
      | song        | from                  |
      | Second Wind | the folder "My music" |
    And I have these rules:
      | name     | plays                        |
      | Cosy     | the playlist "Cosy building" |
      | One song | Second Wind                  |
    When I delete the playlist "Cosy building"
    Then the step of the rule "Cosy" says "That playlist no longer exists. Choose another one."
    When the rule "Cosy" runs
    Then the rule's run says "That playlist no longer exists."
    When I remove the folder "My music" from ShowSteward
    Then the step of the rule "One song" says "That track is no longer in your library. Choose another one."
    When the rule "One song" runs
    Then the rule's run says "That track is no longer in your library."
    And "First Light" is playing

  @core @music/rule-queue-full
  Scenario: A rule can't add to a full queue
    Given 500 songs are up next
    And I have these rules:
      | name    | plays       | when                    |
      | At last | Second Wind | At the end of the queue |
    When the rule "At last" runs
    Then the rule's run says "The queue is full, so nothing was added."
    And the same 500 songs are up next

  @core @9t/viewer-request @music/played-list @music/played-list-new-stream
  Scenario: A viewer asks for a track, and it shows who asked
    Given I am live
    And I have these rules:
      | name     | runs when somebody redeems | plays       |
      | Requests | Play my song               | Second Wind |
    When I play "First Light"
    And Rookwood redeems "Play my song"
    Then viewers can hear "Second Wind"
    When "Second Wind" ends
    Then what has played this stream is:
      | song        | asked for by |
      | Second Wind | Rookwood     |
      | First Light |              |
    When my stream ends
    And 20 minutes pass
    And my stream starts
    Then nothing has played this stream

  @core @music/no-request-for-private-music
  Scenario Outline: A viewer can't ask for music I keep off the stream
    Given I am live
    And viewers can hear "First Light"
    And "Quiet Hours" is <kept off>
    And I have these rules:
      | name     | runs when somebody redeems | plays       |
      | Requests | Play my song               | Quiet Hours |
    When Rookwood redeems "Play my song"
    Then viewers can hear "First Light"
    And the rule's run says:
      | words |
      | <why> |

    Examples:
      | kept off                 | why                                                                                    |
      | labelled "Do not stream" | "Quiet Hours" is labelled "Do not stream", so it can't be asked for while you're live. |
      | excluded                 | "Quiet Hours" is excluded, so it can't be asked for.                                   |
