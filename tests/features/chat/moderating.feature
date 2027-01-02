Feature: Moderating from ShowSteward

  Background:
    Given I am signed in to Twitch
    And Kettle_Kat said "buy followers here" in chat

  @core @6/delete-timeout-ban-warn
  Scenario Outline: What I choose is done on Twitch
    Given I am live
    When I press "<choice>" on Kettle_Kat's message
    Then Twitch is sent:
      | what   | is         |
      | <does> | Kettle_Kat |
      | For    | <for>      |
    And I am told "<told>"

    Examples:
      | choice         | does           | for        | told                                |
      | Delete message | Delete message |            | Message deleted                     |
      | Timeout 1m     | Time out       | 1 minute   | Timed out Kettle_Kat for 1 minute   |
      | Timeout 10m    | Time out       | 10 minutes | Timed out Kettle_Kat for 10 minutes |
      | Timeout 1h     | Time out       | 1 hour     | Timed out Kettle_Kat for 1 hour     |
      | Shoutout       | Shout out      |            | Shouted out Kettle_Kat              |

  @core @chat/banned-with-a-reason
  Scenario: A warning, a time-out and a ban with a reason, unbanned, and banned without one
    When I press "Warn" on Kettle_Kat's message, with "No adverts please"
    Then Twitch is sent:
      | what | is                |
      | Warn | Kettle_Kat        |
      | Why  | No adverts please |
    And I am told "Warned Kettle_Kat"
    When I press "Timeout 1h" on Kettle_Kat's message, with "adverts"
    Then Twitch is sent:
      | what     | is         |
      | Time out | Kettle_Kat |
      | For      | 1 hour     |
      | Why      | adverts    |
    And I am told "Timed out Kettle_Kat for 1 hour"
    When I press "Ban" on Kettle_Kat's message, with "Spam"
    Then Twitch is sent:
      | what | is         |
      | Ban  | Kettle_Kat |
      | Why  | Spam       |
    And I am told "Banned Kettle_Kat"
    When I press "Unban" on Kettle_Kat's card
    Then Kettle_Kat isn't banned
    And I am told "Unbanned Kettle_Kat"
    When I press "Ban" on Kettle_Kat's message
    Then Twitch is sent:
      | what | is         |
      | Ban  | Kettle_Kat |
      | Why  |            |
    And I am told "Banned Kettle_Kat"

  @core @chat/moderator-made-and-removed
  Scenario: Making somebody a VIP and a moderator, and taking each back
    When I press "Make VIP" on Kettle_Kat's message
    Then Twitch is sent:
      | what     | is         |
      | Make VIP | Kettle_Kat |
    And I am told "Kettle_Kat is now a VIP"
    When I press "Remove VIP" on Kettle_Kat's message
    Then Twitch is sent:
      | what       | is         |
      | Remove VIP | Kettle_Kat |
    And I am told "Kettle_Kat is no longer a VIP"
    When I press "Make moderator" on Kettle_Kat's message
    Then Twitch is sent:
      | what           | is         |
      | Make moderator | Kettle_Kat |
    And I am told "Kettle_Kat is now a moderator"
    When I press "Remove moderator" on Kettle_Kat's message
    Then Twitch is sent:
      | what             | is         |
      | Remove moderator | Kettle_Kat |
    And I am told "Kettle_Kat is no longer a moderator"

  @core @chat/commands-done-on-twitch
  Scenario: Followers only and an announcement are done on Twitch, and I am told
    When I set "Followers only" to "10 minutes"
    Then Twitch is sent:
      | what           | is         |
      | Followers only | 10 minutes |
    And I am told "Followers-only on: followed for 10 minutes"
    When I announce "hello" in chat
    Then Twitch is sent:
      | what     | is    |
      | Announce | hello |
    And I am told "Announcement sent"

  @core @chat/slash-nobody-by-that-name
  Scenario: A name nobody has is refused
    Given Twitch has no account called "Kettel_Kat"
    When I time out "Kettel_Kat" by name
    Then Twitch isn't sent "Time out"
    And I am told "There is no Twitch account called kettel_kat."

  @screen @chat/ban-asks-first
  Scenario: A ban asks first, and Cancel bans nobody
    Given I have the dashboard open
    When I press "Ban…" on Kettle_Kat's message
    Then I am asked "Ban Kettle_Kat?"
    And "Reason" is empty
    And I can press "Ban"
    And ShowSteward isn't asked to do anything
    When I answer "Cancel"
    Then "Ban Kettle_Kat?" closes
    And ShowSteward isn't asked to do anything
    And the Chat panel says "buy followers here"

  @screen @chat/warning-needs-a-reason
  Scenario: A warning needs a reason, and making or removing a moderator asks first
    Given ModMina said "hello" in chat
    And I have the dashboard open
    When I press "Warn…" on Kettle_Kat's message
    Then "Reason" is empty
    And I can't press "Send warning"
    When I press the key "Escape"
    And I press "Make moderator…" on Kettle_Kat's message
    Then I am asked "Make Kettle_Kat a moderator?"
    When I answer "Cancel"
    Then ShowSteward isn't asked to do anything
    When I press "Remove moderator…" on ModMina's message
    Then I am asked "Remove ModMina as a moderator?"
    And ShowSteward isn't asked to do anything

  @core @76/real-timeout-undo
  Scenario: A time-out can be undone
    When I press "Timeout 1m" on Kettle_Kat's message
    Then Kettle_Kat is timed out for 1 minute
    When I press "Undo"
    Then Kettle_Kat isn't timed out
    And I am told "Ended Kettle_Kat's timeout"

  @core @chat/undo-never-lifts-a-ban
  Scenario Outline: Undo only ever ends a time-out
    When I press "Timeout 1m" on Kettle_Kat's message
    And <since>
    And I press "Undo"
    Then I am told "<told>"
    And Kettle_Kat <is> banned

    Examples:
      | since                                      | is    | told                                                                                    |
      | ModMina chooses "Ban" for Kettle_Kat on Twitch | is    | Kettle_Kat has been banned since, so the ban stays. Use Unban on their card to lift it. |
      | 1 minute passes                            | isn't | Kettle_Kat is not timed out any more.                                                   |

  @screen @chat/undo-ends-the-time-out @chat/deleting-has-no-undo
  Scenario: A time-out offers Undo, and deleting does not
    Given I have the dashboard open
    When I press "Timeout 1m" on Kettle_Kat's message
    Then I am told "Timed out Kettle_Kat for 1 minute"
    When I press "Undo"
    Then ShowSteward is asked to "End time-out", with:
      | what | is         |
      | Who  | Kettle_Kat |
    When Kettle_Kat says "hello again" in chat
    And I press "Delete message" on Kettle_Kat's message
    Then I am not asked anything
    And I am told "Message deleted"
    And the page has no "Undo"

  @core @6/moderation-permission-asked @chat/works-once-allowed
  Scenario: ShowSteward asks when Twitch has not let it moderate, and works once allowed
    Given Twitch has not let ShowSteward "Moderation"
    When I press "Timeout 1m" on Kettle_Kat's message
    Then Kettle_Kat isn't timed out
    And I am told "ShowSteward does not have Twitch's permission to moderate your chat yet. Choose Allow on Twitch, then try again."
    When I press "Pin message" on Kettle_Kat's message
    Then above my chat, "Pinned message" isn't showing
    And I am told "ShowSteward does not have Twitch's permission to moderate your chat yet. Choose Allow on Twitch, then try again."
    When I let ShowSteward "Moderation" on Twitch
    And I press "Timeout 1m" on Kettle_Kat's message
    Then Kettle_Kat is timed out for 1 minute

  @screen @chat/moderating-offers-allow
  Scenario: The refusal has the button to allow it
    Given Twitch has not let ShowSteward "Moderation"
    And I have the dashboard open
    When I press "Timeout 1m" on Kettle_Kat's message
    Then I am told "Not done"
    And I am told "ShowSteward does not have Twitch's permission to moderate your chat yet. Choose Allow on Twitch, then try again."
    And I can press "Allow on Twitch"

  @core @chat/why-it-was-not-done
  Scenario Outline: When Twitch refuses, I am told why
    Given these people chatted:
      | who     | says  |
      | ModMina | hello |
      | VipVera | hello |
    And <this happened>
    When I press "<choice>" on <who>'s message
    Then I am told "<told>"
    And nothing changes on Twitch

    Examples:
      | this happened                          | choice         | who        | told                                                                                                    |
      | 1 day passes                           | Delete message | Kettle_Kat | That message has gone, or is more than 6 hours old: Twitch only deletes messages from the last 6 hours. |
      | ModMina says "good evening" in chat    | Delete message | ModMina    | Twitch does not let you delete another moderator's message.                                             |
      | ModMina chooses "Ban" for Kettle_Kat on Twitch | Ban            | Kettle_Kat | Kettle_Kat is already banned.                                                                           |
      | my channel has no VIP places left      | Make VIP       | Kettle_Kat | Your channel has no VIP places left. Remove a VIP first.                                                |
      | ModMina says "good evening" in chat    | Make VIP       | ModMina    | ModMina is a moderator. Remove them as a moderator first.                                               |
      | VipVera says "good evening" in chat    | Make moderator | VipVera    | VipVera is a VIP. Remove their VIP first.                                                               |
      | Twitch can't be reached                | Timeout 1m     | Kettle_Kat | Twitch could not be reached, so nothing was changed. Try again.                                         |

  @core @76/test-line-menu @chat/test-line-undo-and-delete
  Scenario: Moderating somebody made up stays in ShowSteward
    Given I sent the test "Chat lines"
    When I press "Timeout 1m" on mossy_owl's message
    Then I am told "Timed out mossy_owl for 1 minute (test)"
    And mossy_owl's message is marked "removed"
    And nothing is sent to Twitch
    When I press "Undo"
    Then I am told "Ended mossy_owl's timeout (test)"
    And nothing is sent to Twitch
    When I press "Delete message" on alexplays's message
    Then I am told "Message deleted (test)"
    And nothing is sent to Twitch

  @core @chat/rehearsal-viewer-timed-out
  Scenario: A pretend viewer in a rehearsal can be timed out for practice
    Given I started a rehearsal
    And a pretend viewer has chatted
    When I press "Timeout 1m" on the pretend viewer's message
    Then I am told that they were timed out for 1 minute, with "(test)" after it
    And the pretend viewer's message is marked "removed"
    And nothing is sent to Twitch

  @screen @chat/test-line-menu-says-so @chat/acted-out-says-so
  Scenario: What I do to a made-up viewer is said to be acted out
    Given I sent the test "Chat lines"
    And I have the dashboard open
    When I open the menu of mossy_owl's message
    Then the page says "A test line: what you pick here happens in ShowSteward only. Nothing is sent to Twitch."
    And the page has none of these:
      | choice         |
      | Reply          |
      | View profile   |
      | Pin message    |
      | Show on stream |
    When I choose "Timeout for 1 minute"
    Then I am told "Timed out mossy_owl for 1 minute (test)"
    And I am told "Acted out in ShowSteward only: nothing was sent to Twitch."
    And I can press "Undo"
    And mossy_owl's message is marked "removed"
    When I press "Delete message" on alexplays's message
    Then I am told "Message deleted (test)"
    And I am told "Acted out in ShowSteward only: nothing was sent to Twitch."
    And "Message deleted (test)" has no "Undo"
    And alexplays's message is marked "removed"

  @screen @chat/rehearsal-menu-says-so
  Scenario: The menu of a pretend viewer in a rehearsal says so too
    Given I started a rehearsal
    And a pretend viewer has chatted
    When I open the menu of the pretend viewer's message
    Then the page says "A pretend viewer: what you pick here happens in ShowSteward only. Nothing is sent to Twitch."
    And the page has none of these:
      | choice         |
      | Reply          |
      | View profile   |
      | Pin message    |
      | Show on stream |
