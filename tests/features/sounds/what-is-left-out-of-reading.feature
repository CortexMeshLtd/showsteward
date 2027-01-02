Feature: Messages are cleaned up before they are read

  @core @9k/try-it-clean-up @sounds/links-read-when-allowed @sounds/said-as-words
  Scenario: Try it shows what is left out, and the rest is said the way people say it
    When I set "Cut long messages at" to "50 characters"
    Then Try it reads these as:
      | typed                                                                      | read                                               |
      | look https://example.com/clip Kappa Kappa Kappa Kappa Kappa                | look Kappa Kappa Kappa                             |
      | This message is far too long to read all of it out on stream, so it is cut | This message is far too long to read all of it out |
      | This message is far too long to read all of it outside, so it is cut       | This message is far too long to read all of it     |
      | https://example.com                                                        | Nothing: it would be skipped.                      |
      | sooooo good                                                                | soo good                                           |
    When I turn off "Leave out links"
    Then Try it reads these as:
      | typed               | read                |
      | https://example.com | https://example.com |
    And the voice says these as:
      | typed      | said                           |
      | pixel_pete | pixel pete                     |
      | £5.50      | five pounds fifty pence        |
      | the 3rd    | the third                      |
      | 1,500 bits | one thousand five hundred bits |

  @core @9k/blocked-terms-left-out @sounds/blocked-terms-granted @sounds/blocked-word-in-chat @sounds/blocked-terms-kept-offline
  Scenario: A blocked word is never read, however it is written, or while Twitch can't be reached
    Given my overlay is open in OBS
    And Twitch has not let ShowSteward "Blocked terms"
    And my blocked terms on Twitch have "darn*"
    And I have the command "!tts", with:
      | what       | is              |
      | Read aloud | What they typed |
    When I let ShowSteward "Blocked terms" on Twitch
    Then "Blocked terms" says "Granted"
    And Try it reads these as:
      | typed               | read        |
      | darned good stream  | good stream |
      | d4rn good stream    | good stream |
      | darn_good stream    | good stream |
      | d a r n good stream | good stream |
    When ModMina says "!tts darn it, nice" in chat
    Then viewers can hear "it, nice" read aloud
    When Twitch can't be reached
    And ShowSteward restarts
    Then Try it reads these as:
      | typed         | read     |
      | darn it, nice | it, nice |

  @core @sounds/innocent-words-read
  Scenario: A harmless word with a blocked word inside it is read
    When I block the words:
      | word |
      | ass  |
      | hell |
      | darn |
    Then Try it reads these as:
      | typed              | read               |
      | a classic assassin | a classic assassin |
      | he'll be back      | he'll be back      |
      | darned good        | darned good        |

  @by-hand @sounds/real-blocked-terms @to-build
  Scenario: My real blocked terms are never read
    Given I added "darn*" to the blocked terms on my real channel and allowed ShowSteward to see them
    When a friend who is a moderator types "!tts darn it, nice" in my chat
    Then the overlay reads "it, nice"
