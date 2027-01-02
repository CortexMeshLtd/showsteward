Feature: Changes to a show are never lost

  Background:
    Given my show "Friday" has the parts:
      | part          | scene         | planned    | moves on by itself |
      | Starting soon | Starting soon |            |                    |
      | Chat          | Chat          | 20 minutes | yes                |
      | Gameplay      | Gameplay      |            |                    |

  Rule: While I make them

    @screen @52/two-windows-and-service-away @show/two-changes-at-once-both-kept
    Scenario: A change waits for the background service, and one made somewhere else at the same time is kept too
      Given I have the show "Friday" open
      When ShowSteward doesn't answer the page
      And I rename the part "Chat" to "Chat time"
      Then the page says "ShowSteward's background service isn't running. Your changes are saved when it is back."
      When ShowSteward answers the page again
      Then the list "Parts, in order" has:
        | part          | planned    |
        | Starting soon |            |
        | Chat time     | 20 minutes |
        | Gameplay      |            |
      And nothing is waiting to be saved
      When I open the part "Chat time"
      And I type "Talking" in "Name of this part"
      And the show "Friday" is changed in another window to have:
        | what                       | is      |
        | Planned length of Gameplay | 2 hours |
      And I open the show "Friday"
      Then the list "Parts, in order" has:
        | part          | planned    |
        | Starting soon |            |
        | Talking       | 20 minutes |
        | Gameplay      | 2 hours    |
      And nothing is waiting to be saved

    @screen @show/change-that-cannot-be-saved
    Scenario Outline: A change that can't be saved says why, and I choose what to do
      Given ShowSteward has just made its copy of my running orders
      And the file "shows.json" can't be read
      And I have the show "Friday" open
      When I rename the part "Chat" to "Chat time"
      Then the page says "A change isn't saved. ShowSteward couldn't read your running orders yet, so nothing was changed. It keeps trying: try again in a moment."
      When the file "shows.json" can be read again
      And I press "<button>"
      Then "<name>" is in the list
      And nothing is waiting to be saved

      Examples:
        | button    | name      |
        | Try again | Chat time |
        | Undo it   | Chat      |

    @screen @show/change-left-behind-is-gone
    Scenario: A change I leave behind isn't saved later
      Given ShowSteward has just made its copy of my running orders
      And the file "shows.json" can't be read
      And I have the show "Friday" open
      When I rename the part "Chat" to "Chat time"
      And I open the Alerts page
      And the file "shows.json" can be read again
      And I answer "Leave anyway"
      And 10 seconds pass
      Then the show "Friday" is as I left it

  Rule: While the show is running

    @screen @show/changing-the-running-show @show/part-i-am-in-cannot-be-deleted @show/running-show-cannot-be-deleted
    Scenario: The Studio says what a change to the running show does, and what can't be deleted
      Given the show is in the part "Gameplay"
      When I open the show "Friday"
      Then the page says:
        | words                                                                                              |
        | This show is running, in part 3, Gameplay.                                                         |
        | Changes count from the next part you move to. The part you are in can be changed, but not deleted. |
      And I can't choose "Delete" in the menu of "Gameplay", as "You are in it now"
      And I can't press "Delete", as "End the show first"

    @core @show/change-counts-from-the-next-part @show/typing-a-length-does-not-move-on
    Scenario: A shorter length doesn't throw me out of the part, and a later part does what I gave it since
      Given the show has been in the part "Chat" for 15:00
      When I change the part "Chat" to have:
        | what    | is         |
        | Planned | 10 minutes |
      Then the show is in the part "Chat"
      And I have a minute to press "Stay here"
      When I change the part "Gameplay" to have:
        | what                   | is         |
        | Send a message in chat | Game time! |
      And I press "Next"
      Then ShowSteward says "Game time!" in chat

  Rule: When the file can't be used

    @core @show/shows-saved-by-a-newer-version
    Scenario: Shows saved by a newer ShowSteward are left alone
      Given the file "shows.json" was saved by a newer ShowSteward
      When I make a show from "A normal stream"
      Then I am told "Your running orders were saved by a newer ShowSteward, so they can't be changed here. Update ShowSteward to change them."
      And the file "shows.json" is as it was

    @core @show/shows-file-cannot-be-read
    Scenario: Shows that can't be read yet are not written over
      Given ShowSteward has just made its copy of my running orders
      And the file "shows.json" can't be read
      When I make a show from "A normal stream"
      Then I am told "ShowSteward couldn't read your running orders yet, so nothing was changed. It keeps trying: try again in a moment."
      When the file "shows.json" can be read again
      Then the show "Friday" is as I left it
