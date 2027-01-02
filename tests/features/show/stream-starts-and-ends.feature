Feature: Things that wait for my stream to start or end

  @core @33/timer-at-stream-start
  Scenario: A message for the start of a stream is posted once for each new stream
    Given I have the timed message "Welcome in!", with:
      | what                                                      | is          |
      | Message                                                   | Welcome in! |
      | Also post when the stream starts, whatever the chat lines | on          |
    When my stream starts
    Then ShowSteward says "Welcome in!" in chat
    When my stream drops for 9 minutes
    Then nothing is said in chat
    When my stream drops for 11 minutes
    Then ShowSteward says "Welcome in!" in chat
    When ShowSteward restarts
    Then nothing is said in chat
    When I pause the chat timers
    And my stream drops for 11 minutes
    Then nothing is said in chat
