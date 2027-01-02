Feature: Choose what is read aloud

  @screen @9k/read-aloud-steps @9k/skip-reading-step @sounds/read-step-starts-as @sounds/words-of-my-own
  Scenario: A rule can read aloud, and skip what is being read
    Given my usual voice is "Stuart Bell"
    And "Usual speed" is set to "1.25×"
    And I have the rule "Say it out loud" open
    When I press "Add a step"
    Then these say:
      | what                          | says |
      | Read aloud                    | New  |
      | Skip what is being read aloud | New  |
    And "Read aloud" is in the list
    And "Skip what is being read aloud" is in the list
    When I choose "Read aloud"
    Then the page says:
      | words                                          |
      | Your usual voice (Stuart Bell)                 |
      | 1.25×                                          |
      | Read their message aloud                       |
      | Waits for any alert in front of it, then reads |
    When I choose "Words of my own"
    And I type "Welcome in, {user}!" in "Words to read"
    And I press "Save"
    And I open the rule "Say it out loud"
    Then the page says 'Read "Welcome in, {user}!" aloud'
    When I choose "Skip what is being read aloud" for "Add a step"
    Then the page says "Readings waiting for their turn still play"

  @screen @9k/tts-command @sounds/command-sample @sounds/command-own-words
  Scenario: A command can read what a viewer types
    Given I have the command "!tts" open
    When I choose "Read aloud" for "Add a step"
    Then "What they typed" is chosen
    And the page says "{input}"
    And the page says "What will be read"
    When I type "hello https://example.com chat" in "Sample of what the viewer typed"
    Then the page says 'Read as: "hello chat"'
    When I choose "Words of my own"
    Then "Words to read" has the words "{user} says: {input}"

  @screen @9k/alert-message-from-amount
  Scenario: An alert can read its message, from an amount I choose
    Given the cheer alert has:
      | what                   | is  |
      | Read the message aloud | Off |
    When I open the cheer alert
    And I turn on "Read the message aloud"
    And I type "100" in "Only for"
    And I type "what a build" in "{message}"
    Then these say:
      | what                   | says          |
      | Read the message aloud | Their message |
      | Only for               | 100           |
    And the page says 'Then read: "what a build"'
    When I press "Play"
    Then the preview plays the alert

  @core @sounds/my-words-are-read @sounds/only-from-an-amount @sounds/cheer-words-not-read
  Scenario: A follower's name, and cheers from 100 bits, are read after the alert
    Given my overlay is open in OBS
    And the follow alert is off
    And I have the rule "Say it out loud", with:
      | step       | does                |
      | When       | Somebody follows    |
      | Read aloud | Welcome in, {user}! |
    And the cheer alert has:
      | what                   | is       |
      | Read the message aloud | On       |
      | Only for               | 100 bits |
    When Kettle_Kat follows me
    Then viewers can hear "Welcome in, Kettle Kat!" read aloud
    When what viewers hear finishes
    And Kettle_Kat cheers 99 bits with "what a build"
    And Kettle_Kat's cheer alert finishes
    Then viewers can't hear "what a build"
    When Rookwood cheers 100 bits with "Cheer100 great stream"
    Then viewers can hear "great stream" read aloud
    When what viewers hear finishes
    And SubSam cheers 500 bits with "what a build"
    Then viewers can hear "what a build" read aloud

  @core @sounds/alert-not-played-not-read
  Scenario Outline: A message isn't read when its alert didn't play: <what I do>
    Given my overlay is open in OBS
    And the cheer alert has:
      | what                   | is |
      | Read the message aloud | On |
    And <before>
    When Kettle_Kat cheers 100 bits with "what a build"
    And <what I do>
    Then viewers can't hear "what a build"
    And nothing is waiting

    Examples:
      | before                             | what I do                             |
      | alerts are playing                 | I skip what is playing                |
      | alerts are held                    | I press "Catch up in one"             |
      | Rookwood's follow alert is playing | I take out "Cheer alert · Kettle_Kat" |
